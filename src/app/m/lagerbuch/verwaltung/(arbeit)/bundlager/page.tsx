import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, type DB } from "../../../_db/client";
import { artikel } from "../../../_db/schema";
import { BUNDLAGER_ID, BUNDLAGER_NAME, HANDLAGER_ID, ortZeile } from "../../../_lib/konstanten";
import { bestandJeArtikelImBereich } from "../../../_lib/lesepfade/bestand";
import {
  lagerArtikelDaten, lagerArtikelVon, lagerAus, versorgungslagerJeEinheit,
} from "../../../_lib/lesepfade/lager";
import { lagerOrte, lagerSchraenke, ortStamm } from "../../../_lib/lesepfade/orte";
import { hatPlatz, platzText } from "../../../_lib/domain/lagerplatz";
import { braucht } from "../../../_lib/domain/vorschlag";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { BundLagerListe, type BundLagerZeile } from "./BundLagerListe";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

/**
 * IDA-450 — DAS BUND-LAGER IN DER VERWALTUNG.
 *
 * Dieselbe Artikelliste wie der Handlager (Entscheidung 05.12.2026), aber mit dem Fach, der
 * Mindestmenge und dem Bestand IM BUND-LAGER. Wareneingang geht über den Artikel („Zugang", Ziel
 * Bund-Lager), die Bestellliste über „Bestellung" mit dem Lager-Umschalter; hier stehen Pflege und
 * das Umbuchen zwischen den Lagern, das nur mit Begründung geht.
 *
 * Kein antd-Compound in dieser Server Component (Falle 1); Tabelle und Dialoge sind die Insel.
 */
export function bundlagerInhalt(db: DB) {
  const lager = lagerAus(db, BUNDLAGER_ID);
  if (!lager) {
    return (
      <>
        <SeitenKopf titel={BUNDLAGER_NAME} />
        <p>Das {BUNDLAGER_NAME} ist in dieser Datenbank nicht eingerichtet.</p>
      </>
    );
  }
  const handlager = lagerAus(db, HANDLAGER_ID)!;
  const imBund = bestandJeArtikelImBereich(db, lagerOrte(db, BUNDLAGER_ID));
  const imHand = bestandJeArtikelImBereich(db, lagerOrte(db, HANDLAGER_ID));
  const daten = lagerArtikelDaten(db, BUNDLAGER_ID);
  // IDA-476: Schränke des Bund-Lagers, als Platz wählbar und für die Spalte „Platz".
  const schraenke = lagerSchraenke(db, BUNDLAGER_ID).map((o) => ({ id: o.id, name: o.name }));
  const schrankName = new Map(schraenke.map((o) => [o.id, o.name]));
  const platzVon = (l: { schrankId: string | null; ebene: number | null; fach: string }) => ({
    schrank: (l.schrankId && schrankName.get(l.schrankId)) || null, ebene: l.ebene, fach: l.fach,
  });

  const zeilen: BundLagerZeile[] = db.select({
    id: artikel.id, name: artikel.name, einheit: artikel.einheit, kategorie: artikel.kategorie,
  }).from(artikel).where(eq(artikel.aktiv, true)).all()
    .map((a) => {
      const l = lagerArtikelVon(daten, a.id);
      const bestand = imBund.get(a.id) ?? 0;
      return {
        id: a.id, name: a.name, einheit: a.einheit, kategorie: a.kategorie,
        fach: l.fach, mindestbestand: l.mindestbestand, bestand,
        handlagerBestand: imHand.get(a.id) ?? 0,
        unterMindest: braucht(bestand, l.mindestbestand),
        schrankId: l.schrankId, ebene: l.ebene, nachfuellSchrankId: l.nachfuellSchrankId,
        nachfuellEbene: l.nachfuellEbene, nachfuellFach: l.nachfuellFach,
        platz: hatPlatz(platzVon(l)) ? platzText("", platzVon(l)).replace(/^-Fach /, "Fach ") : "",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "de") || a.id.localeCompare(b.id));

  const stamm = ortStamm(db);
  const einheiten = [...versorgungslagerJeEinheit(db)]
    .filter(([, lagerId]) => lagerId === BUNDLAGER_ID)
    .map(([id]) => stamm.get(id))
    .filter((o) => o !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  return (
    <>
      <SeitenKopf
        titel={lager.name}
        beschreibung={einheiten.length > 0 ? (
          <>
            Versorgt:{" "}
            {einheiten.map((e, i) => (
              <span key={e.id}>
                {i > 0 ? ", " : ""}
                <Link href={verwaltungDetailPfad("fahrzeuge", e.id)}>{ortZeile(e)}</Link>
              </span>
            ))}
          </>
        ) : (
          "Noch keine Einheit wird aus diesem Lager versorgt. Das stellst du auf der Seite der Einheit ein."
        )}
      />
      <BundLagerListe
        zeilen={zeilen}
        lager={{ id: lager.id, name: lager.name, schraenke }}
        handlager={{ id: handlager.id, name: handlager.name }}
      />
    </>
  );
}

export default async function BundLagerSeite() {
  await requireLagerbuchAdmin();
  return bundlagerInhalt(getDb());
}

export const metadata = { title: BUNDLAGER_NAME };
