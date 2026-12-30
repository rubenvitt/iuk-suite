import type { ReactNode } from "react";
import { Card } from "antd";
import { Ruhezustand } from "@/core/ruhe";
import { SPACE } from "@/core/theme/tokens";
import { getDb, type DB } from "../../../_db/client";
import { ampelTon, fmtVerfall } from "../../../_lib/format";
import { lagerortVerfallListe, verfallSeitenListe } from "../../../_lib/lesepfade/verfall";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { LagerWahl } from "../LagerWahl";
import { lagerAus, lagerListe } from "../../../_lib/lesepfade/lager";
import { einWert } from "../../../_lib/suchparameter";
import {
  HandlagerVerfallTabelle,
  type HandlagerVerfallZeile,
} from "./HandlagerVerfallTabelle";
import {
  OrtVerfallTabelle,
  type OrtVerfallZeile,
} from "./OrtVerfallTabelle";
import { zeitFormat } from "@/core/zeit";
import { ortHref } from "./ortPfad";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

const GEMELDET_FORMAT = zeitFormat("de-DE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/**
 * DIE BEIDEN HAELFTEN DIESER SEITE SIND VERSCHIEDEN GEBAUT, UND DAS IST DER
 * PUNKT — nicht ein liegengebliebener Umbau.
 *
 * OBEN, HANDLAGER: eine ARBEITSLISTE, an der gebucht wird. Seit IDA-238 eine
 * Tabelle (vorher `ul`/`li`) mit Suche, Statusfilter und Auswahl: abgelaufene
 * Chargen lassen sich gemeinsam aussondern, mit EINER Rueckfrage, die alle
 * nennt. Jede Zeile nennt weiter ihre LIEGEPLAETZE (DRK-339), und bei mehreren
 * Liegeplaetzen kann ihr Einzelknopf genau einen Schrank ausraeumen. Begruendung des
 * Wechsels im Kopf von `HandlagerVerfallTabelle.tsx`.
 *
 * ⚠️ SEIT IDA-379 NENNT SIE AUCH, WAS DRAUSSEN LIEGT („liegt ausserdem in:
 * KTW 1 (6 Stk)", mit Sprung zur Einheit), und fuehrt eine abgelaufene Charge
 * auch dann, wenn im Handlager nichts mehr von ihr liegt. Vorher fehlte die
 * ganz, waehrend die Artikel-Schublade „abgelaufen: KTW 1 6" zeigte. Eine
 * solche Zeile hat keinen Knopf: gebucht wird hier weiter nur der
 * Handlager-Rest; was draussen liegt, wird auf der Seite der Einheit bzw. der
 * Entnahmebox ausgesondert — dorthin fuehrt der Sprung.
 *
 * ⚠️ UND SIE BLEIBT NACH DRINGLICHKEIT SORTIERT, NICHT NACH SCHRANK
 * (DRK-339, offene Frage „nach Schrank filterbar?"). Ein Schrankfilter
 * tauschte die Frage „was ist am dringendsten?" gegen „was ist hier?"; die
 * Suche findet einen Schrank trotzdem, weil sie die Liegeplaetze mitliest.
 *
 * UNTEN, FAHRZEUGE: eine Tabelle (DRK-298). Hier gibt es NICHTS ZU BUCHEN — ein
 * gemeldeter Fahrzeugverfall ist eine Meldung, keine Charge (ein Datum je Ort
 * und Artikel in `lagerort_verfall`), und `aussondern` bucht ausschliesslich
 * den Handlager-Rest. Die CHARGE, die draussen liegt, steht seit IDA-379 oben
 * mit ihren Orten; diese Tabelle bleibt die Sicht der Meldungen. Was hier gebraucht wird, ist die Antwort
 * auf „was ist an DIESEM Fahrzeug faellig?", und dafuer braucht es einen
 * Fahrzeugfilter. Als flache Aufzaehlung standen die Meldungen eines Fahrzeugs
 * ueber die ganze Liste verstreut.
 *
 * ⚠️ ES BLEIBEN ZWEI TABELLEN, NICHT EINE: oben wird gebucht, unten nur
 * gemeldet. Wer sie zusammenlegt, setzt Aussondern-Knoepfe an Meldungen, die
 * `aussondern` reproduzierbar abweist.
 *
 * ⚠️ „Liegt fuer dieses Fahrzeug nichts vor?" BEANTWORTET DIESE SEITE NICHT,
 * und zwar bewusst: `lagerortVerfallListe` liefert nur vorhandene Meldungen,
 * ein Fahrzeug ohne Meldung fehlt hier also einfach. Die Antwort steht in der
 * FAHRZEUGLISTE, wo jedes Fahrzeug eine Zeile hat und die Verfallsspalte
 * „im gruenen Bereich" von „nichts erfasst" unterscheidet. Eine zweite Liste
 * derselben Aussage hier waere die naheliegende Ergaenzung — und die beiden
 * liefen auseinander.
 */
export function verfallSeitenInhalt(db: DB, jetzt: Date, lagerParam?: string): ReactNode {
  // IDA-454 — je Lager wie Bestellung und Lagerorte; ohne oder mit unbekannter Angabe der Handlager.
  const alle = lagerListe(db);
  const lager = lagerAus(db, lagerParam) ?? alle[0]!;
  const chargen = verfallSeitenListe(db, jetzt, lager.id);
  const gemeldet = lagerortVerfallListe(db, { nurWarnend: true }, jetzt);
  /**
   * ⚠️ DIE AMPEL WIRD HIER AUFGELOEST, NICHT IN DER INSEL. `ampelTon` liegt in
   * einem Modul ohne "use client" und entscheidet den Ton serverseitig; die
   * Client-Insel bekommt nur JSON-sichere Skalare. Ein `Ampel`-Wert ueber die
   * Grenze waere eine Client-Referenz statt eines Wertes (Falle 6).
   */
  const verfallZeilen: OrtVerfallZeile[] = gemeldet.map((meldung) => ({
    schluessel: `${meldung.lagerortId}:${meldung.artikelId}`,
    ortId: meldung.lagerortId,
    ortName: meldung.lagerortName,
    ortKennung: meldung.lagerortKennung,
    ortTyp: meldung.lagerortTyp,
    ortEinheitenart: meldung.lagerortEinheitenart,
    artikelName: meldung.artikelName,
    // IDA-412: je Fach, wenn der Artikel in mehreren liegt und dort eigene Daten gemeldet sind.
    faecherText: meldung.faecher.some((f) => f.verfall)
      ? meldung.faecher.map((f) => (f.verfall ? `${f.fachLabel} ${fmtVerfall(f.verfall)}` : f.fachLabel)).join(" · ")
      : null,
    verfall: meldung.verfall,
    verfallText: fmtVerfall(meldung.verfall),
    statusTon: ampelTon(meldung.ampel),
    statusText: meldung.text,
    abgelaufen: meldung.abgelaufen,
    gemeldetText: GEMELDET_FORMAT.format(meldung.erfasstAt),
  }));

  const chargenZeilen: HandlagerVerfallZeile[] = chargen.map((charge) => ({
    chargeId: charge.chargeId,
    chargenNr: charge.chargenNr,
    artikelName: charge.artikelName,
    verfall: charge.verfall,
    verfallText: fmtVerfall(charge.verfall),
    statusTon: ampelTon(charge.ampel),
    statusText: charge.text,
    abgelaufen: charge.abgelaufen,
    rest: charge.rest,
    einheit: charge.einheit,
    orte: charge.orte,
    // Der Link wird HIER aufgeloest: die Insel bekommt Skalare (Falle 9).
    draussen: charge.draussen.map((ort) => ({
      id: ort.id,
      name: ort.name,
      menge: ort.menge,
      href: ortHref({ ortId: ort.id, ortTyp: ort.typ }),
    })),
  }));

  return (
    <>
      <SeitenKopf
        titel="Verfall"
        beschreibung={alle.length > 1 ? lager.name : undefined}
        aktionen={<LagerWahl lager={alle} aktiv={lager.id} />}
      />

      {/* IDA-379: „Chargen", nicht mehr „Chargen im Handlager" — die Karte
          führt auch abgelaufene Chargen, die nur noch draußen liegen. */}
      <Card title="Chargen" style={{ marginBlockEnd: SPACE.lg }}>
        {chargen.length === 0 ? (
          <Ruhezustand figur="erledigt" titel="Keine auffällige Charge" groesse="klein" />
        ) : (
          <HandlagerVerfallTabelle key={lager.id} zeilen={chargenZeilen} lager={lager} />
        )}
      </Card>

      {/*
        DRK-309: NEUTRAL — die Tabelle darunter führt Fahrzeuge UND Taschen.
        DRK-377: und seit die Kompensationszeile nicht mehr ans Soll gebunden
        ist, auch die Entnahmebox. Ein Verfall, der mit dem Material aus einer
        Einheit in die Kiste gewandert ist, stand bis dahin nirgends auf dieser
        Seite — abgelaufenes Material in der Kiste ist aber genau das, was
        jemand wegräumen muss.
      */}
      <Card title="An Einheiten und in der Entnahmebox gemeldet">
        {verfallZeilen.length === 0 ? (
          <Ruhezustand figur="erledigt" titel="Keine auffällige Verfallsmeldung" groesse="klein" />
        ) : (
          <OrtVerfallTabelle zeilen={verfallZeilen} />
        )}
      </Card>
    </>
  );
}

export default async function VerfallSeite({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireLagerbuchAdmin();
  return verfallSeitenInhalt(getDb(), new Date(), einWert((await searchParams).lager));
}

export const metadata = { title: "Verfall" };
