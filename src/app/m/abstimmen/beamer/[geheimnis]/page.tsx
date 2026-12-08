import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "../../_db/client";
import { wahlPerBeamer } from "../../_lib/wahl/abfragen";
import { beamerStand } from "../../_lib/wahl/beamer";
import { linkBasisAus } from "../../_lib/wahl/seite";
import { Beamer } from "./Beamer";

/*
 * DER BEAMER EINER WAHL (`/beamer/<geheimnis>`). Öffentlich, ohne Anmeldung: das Geheimnis im Pfad ist der
 * Zugang, weil der Rechner am Beamer oft nicht angemeldet ist (Spec Teil 1, Vorbild `feedback/beamer`).
 * Bis „Ausgezählt“ zeigt er nur die Beteiligung. Ohne `loading.tsx` daneben, damit `notFound()` ein echtes
 * 404 bleibt (Falle 23). Keine Shell, kein antd.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Beamer",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function WahlBeamerSeite({ params }: { params: Promise<{ geheimnis: string }> }) {
  const { geheimnis } = await params;
  const ansicht = wahlPerBeamer(getDb(), geheimnis);
  if (!ansicht) notFound();
  return (
    <Beamer
      wahl={{ titel: ansicht.titel, art: ansicht.art, plaetze: ansicht.plaetze, kandidaten: ansicht.kandidaten }}
      anfang={beamerStand(ansicht)}
      codeAdresse={`${linkBasisAus(await headers()).replace(/^https?:\/\//, "")}/w`}
    />
  );
}
