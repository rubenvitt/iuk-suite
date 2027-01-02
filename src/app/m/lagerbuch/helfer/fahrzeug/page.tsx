import { redirect } from "next/navigation";
import { getDb } from "../../_db/client";
import { bereichsAbweisung, startPfad } from "../../_lib/helferBereich";
import { requireHelferSitzung } from "../../_lib/helferZugang";
import { fahrzeugListe } from "../../_lib/lesepfade/fahrzeuge";
import { letzterCheckZeitpunkt } from "../../_lib/lesepfade/checks";
import { fmtDatumZeit } from "../../_lib/zeit";
import { einWert } from "../../_lib/suchparameter";
import { pruefWahl } from "../../_lib/technikUebergang";
import { sitzungsEtikett } from "../../_lib/zugangHerkunft";
import { CheckArtWahl } from "../../_ui/CheckArtWahl";
import { HelferRahmen } from "../../_ui/HelferRahmen";
import { ScanHinweis } from "../../_ui/ScanHinweis";

export const dynamic = "force-dynamic";

/**
 * NACH DEM FAHRZEUG-QR: FAHRZEUG PRÜFEN (IDA-490, Etappe 2) — `/helfer/fahrzeug?fz=<Einheit>`. Die Auswahl selbst ist
 * `_ui/CheckArtWahl.tsx`; `helfer/check` zeigt dieselbe, wenn jemand die Einheit dort wählt (IDA-551). Gibt es den
 * technischen Check nicht (kein Fahrzeug zur Einheit, Fahrzeugverwaltung ohne Adresse, Zugang reicht nicht), geht es
 * dorthin. Die Einheit wählt die Seite wie die Check-Seite: die Bindung der Karte vor `?fz=`. `gescannt` reist mit
 * (DRK-373, `_lib/ortZiel.ts`).
 */
export default async function FahrzeugAuswahl({ searchParams }: { searchParams: Promise<{ fz?: string | string[]; gescannt?: string | string[] }> }) {
  const roh = await searchParams;
  const fz = einWert(roh.fz);
  const gescannt = einWert(roh.gescannt);
  const db = getDb();
  const zugang = await requireHelferSitzung(db);
  if (bereichsAbweisung(zugang, "check")) redirect(startPfad(zugang.reichweite, zugang.fahrzeugBindung));

  const fahrzeuge = fahrzeugListe(db).filter((f) => f.aktiv);
  const gebunden = zugang.fahrzeugBindung ? fahrzeuge.find((f) => f.id === zugang.fahrzeugBindung) : undefined;
  const gewaehlt = gebunden ?? (fz ? fahrzeuge.find((f) => f.id === fz) : undefined);
  const abfrage = new URLSearchParams();
  if (gewaehlt) abfrage.set("fz", gewaehlt.id); else if (fz) abfrage.set("fz", fz);
  if (gescannt) abfrage.set("gescannt", gescannt);
  const checkPfad = `/helfer/check${abfrage.size > 0 ? `?${abfrage}` : ""}`;
  if (!gewaehlt) redirect(checkPfad);

  const wahl = pruefWahl(db, zugang, gewaehlt.id);
  if (!wahl.technik) redirect(checkPfad);

  const uebergangen = gebunden && gescannt && gescannt !== gebunden.id ? fahrzeuge.find((f) => f.id === gescannt) ?? null : null;
  const zuletzt = letzterCheckZeitpunkt(db, gewaehlt.id);
  return (
    <HelferRahmen aktiv="check" titel="Check" reichweite={zugang.reichweite} sitzungsetikett={sitzungsEtikett(zugang)} laeuftAb={zugang.laeuftAb} ueberbestand>
      {uebergangen && <ScanHinweis gescannt={uebergangen} gezeigt={gewaehlt} />}
      <CheckArtWahl
        fahrzeug={gewaehlt}
        gescannt={gescannt}
        letzterCheckText={zuletzt === null ? null : fmtDatumZeit(zuletzt)}
        wahl={wahl}
      />
    </HelferRahmen>
  );
}

export const metadata = { title: "Fahrzeug prüfen" };
