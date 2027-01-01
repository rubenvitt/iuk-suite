import { getDb, type DB } from "../../../_db/client";
import { lagerSchraenke } from "../../../_lib/lesepfade/orte";
import { lagerAus, lagerListe } from "../../../_lib/lesepfade/lager";
import { einWert } from "../../../_lib/suchparameter";
import { Wahlen } from "../../../_ui/fachblatt/Liste";
import { LinkPillen } from "../../../_ui/Pillen";
import { sql } from "drizzle-orm";
import { buchungen } from "../../../_db/schema";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { LagerorteListe, type LagerortZeile } from "./LagerorteListe";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

export function lagerorteSeitenInhalt(db: DB, lagerParam?: string) {
  // IDA-450: die Schränke EINES Lagers; ohne Parameter der Handlager wie bisher.
  const alle = lagerListe(db);
  const lager = lagerAus(db, lagerParam) ?? alle[0]!;
  const schraenke = lagerSchraenke(db, lager.id, false);
  /*
   * Ein Posten = eine Charge mit Rest > 0 an diesem Ort. Die Zahl beantwortet
   * die einzige Frage, die beim Stilllegen zaehlt: „liegt da noch etwas?"
   *
   * ⚠️ EINE ABFRAGE, NICHT EINE JE CHARGE. `better-sqlite3` ist SYNCHRON — eine
   * Schleife mit einer Abfrage je Charge blockierte bei ein paar tausend Chargen
   * die GANZE Suite, nicht nur dieses Modul. Dieselbe Form wie
   * `bestandJeArtikelUndLagerort`.
   */
  const posten = new Map<string, number>();
  const salden = db
    .select({
      lagerortId: buchungen.lagerortId,
      chargeId: buchungen.chargeId,
      summe: sql<number>`sum(${buchungen.menge})`,
    })
    .from(buchungen)
    .groupBy(buchungen.lagerortId, buchungen.chargeId)
    .all();
  for (const zeile of salden) {
    if (zeile.summe <= 0) continue;
    posten.set(zeile.lagerortId, (posten.get(zeile.lagerortId) ?? 0) + 1);
  }

  const zeilen: LagerortZeile[] = schraenke.map((o) => ({
    id: o.id, name: o.name, zugangshinweis: o.zugangshinweis,
    sortierung: o.sortierung, aktiv: o.aktiv, bestandsposten: posten.get(o.id) ?? 0,
  }));

  return (
    <>
      <SeitenKopf titel="Schränke" />
      {alle.length > 1 ? (
        <Wahlen>
          <LinkPillen
            name="Lager" wert={lager.id}
            werte={alle.map((l) => ({ wert: l.id, text: l.name, href: l.id === alle[0]!.id ? "/verwaltung/lagerorte" : `/verwaltung/lagerorte?lager=${l.id}` }))}
          />
        </Wahlen>
      ) : null}
      <LagerorteListe key={lager.id} zeilen={zeilen} lagerId={lager.id} />
    </>
  );
}

export default async function LagerorteSeite({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireLagerbuchAdmin();
  return lagerorteSeitenInhalt(getDb(), einWert((await searchParams).lager));
}

export const metadata = { title: "Lagerorte" };
