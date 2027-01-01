import type { ReactNode } from "react";
import { getDb, type DB } from "../../../../_db/client";
import { quelleAufloeser } from "../../../../_db/quelle";
import { inventurLaeufe, umfangText } from "../../../../_lib/lesepfade/inventurVerlauf";
import { ortNamensaufloesung } from "../../../../_lib/lesepfade/orte";
import { fmtDatumZeit } from "../../../../_lib/zeit";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { VerlaufListe } from "./VerlaufListe";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";

export const dynamic = "force-dynamic";

/**
 * DRK-299 — Verlauf abgeschlossener Inventuren. Server Component: kein
 * Compound-Zugriff auf antd (Falle 1), kein Icon-Paket (Falle 7), die Tabelle
 * mit ihren `render`-Funktionen lebt in der Client-Insel (Falle 9) und bekommt
 * nur Primitive.
 */
export function verlaufSeitenInhalt(db: DB): ReactNode {
  const { laeufe, begrenzt } = inventurLaeufe(db);
  // EINMAL bauen — der Resolver laedt beide Lookup-Tabellen (`_db/quelle.ts`).
  const person = quelleAufloeser(db);
  /*
   * DRK-337 — EINMAL fuer die ganze Liste, nicht je Zeile: `lagerorte` ist
   * winzig, aber eine Abfrage je Lauf waere trotzdem die falsche Form (Kopf von
   * `lesepfade/bestand.ts`: `better-sqlite3` ist synchron).
   */
  const aufloesung = ortNamensaufloesung(db);
  return (
    <>
      <SeitenKopf titel="Inventuren" />
      <VerlaufListe
        begrenzt={begrenzt}
        zeilen={laeufe.map((l) => ({
          id: l.id, href: verwaltungDetailPfad("inventur/verlauf", l.id),
          umfang: umfangText(l.umfang, aufloesung, l.abdeckung),
          neben: [fmtDatumZeit(l.ts), person(l.quelleTyp, l.quelleId), l.kommentar].filter(Boolean).join(", "),
          positionen: l.positionen, abweichungen: l.abweichungen,
        }))}
      />
    </>
  );
}

export default async function InventurVerlaufSeite() {
  await requireLagerbuchAdmin();
  return verlaufSeitenInhalt(getDb());
}

export const metadata = { title: "Inventuren" };
