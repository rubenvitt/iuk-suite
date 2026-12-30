import { Button } from "antd";
import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import {
  eindeutigeLabels,
  zaehlOrtAus,
  zaehlOrtBeschreibung,
  zaehlOrtLabel,
  ZAEHLORT_PARAM,
  zaehlOrtWert,
  type ZaehlOrt,
} from "../../../_lib/inventurOrt";
import { inventurZeilen } from "../../../_lib/lesepfade/inventur";
import { lagerAus, lagerListe } from "../../../_lib/lesepfade/lager";
import { lagerSchraenke, zaehlBereich } from "../../../_lib/lesepfade/orte";
import { einWert } from "../../../_lib/suchparameter";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { InventurForm } from "./InventurForm";
import { LagerWahl } from "../LagerWahl";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

/**
 * ⚠️ `string[]` STEHT HIER MIT ABSICHT (Codex-Befund zu DRK-337). Nexts
 * `SearchParams` ist `string | string[] | undefined`; ein enger Typ an dieser
 * Stelle waere eine Behauptung ueber die Laufzeit, die `?zaehlort=a&zaehlort=b`
 * widerlegt — und zwar mit HTTP 500, ohne dass `typecheck` oder `build` etwas
 * melden. Was daraus folgt, entscheidet `zaehlOrtAus`.
 *
 * ⚠️ DER PARAMETER HEISST SEIT DRK-371 `zaehlort` UND NICHT MEHR `ort`, damit
 * alte und neue Form nicht im selben Namen liegen; die Begruendung steht bei
 * `ZAEHLORT_PARAM`. Ein `?ort=…` aus einem Lesezeichen wird hier deshalb gar
 * nicht mehr gelesen.
 */
type InventurSuchparameter = { [ZAEHLORT_PARAM]?: string | string[]; lager?: string | string[] };

export function inventurSeitenInhalt(
  db: DB, now: Date = new Date(), suchparameter: InventurSuchparameter = {},
): ReactNode {
  /*
   * DRK-337 — DER GEWAEHLTE ORT STEHT IN DER URL, nicht im Zustand der Insel.
   * Die Erwartungszahl jeder Zeile kommt aus der Datenbank; eine Auswahl, die
   * nur im Browser stuende, muesste sie nachladen oder raten. `force-dynamic`
   * steht ohnehin schon oben.
   */
  // IDA-453 — das Lager wie im Bestellvorschlag: `?lager=bundlager`, sonst der Handlager.
  const alle = lagerListe(db);
  const lager = lagerAus(db, einWert(suchparameter.lager)) ?? alle[0]!;
  const gewuenscht = zaehlOrtAus(suchparameter[ZAEHLORT_PARAM]);
  const gewaehlt = zaehlBereich(db, gewuenscht, lager.id);
  /*
   * ⚠️ EIN UNBEKANNTER ORT FAELLT AUF DAS GANZE LAGER ZURUECK, wie
   * `checks/page.tsx` mit einem unbekannten Fahrzeug. Die Alternative — eine
   * Fehlerseite — nuetzte niemandem: die haeufigste Ursache ist ein Schrank,
   * den jemand inzwischen umgehaengt hat, und dann ist die Vorgabe richtig.
   * DIE ACTION IST DABEI STRENGER (`ortUnbekannt`): dort wuerde still gegen
   * einen anderen Bestand gebucht als den gezaehlten.
   */
  const ortId = gewaehlt ? gewuenscht : null;
  const bereich = gewaehlt ?? zaehlBereich(db, null, lager.id)!;
  const schraenke = lagerSchraenke(db, lager.id);
  const ortName = ortId === null ? undefined : schraenke.find((o) => o.id === ortId)?.name;
  /*
   * ⚠️ STILLGELEGTE SCHRAENKE STEHEN NICHT IN DER AUSWAHL — ABER DER GERADE
   * GEWAEHLTE SCHON. „Inaktiv" heisst allein „taucht in der Zugangsauswahl nicht
   * mehr auf" (`lesepfade/orte.ts`); Bestand liegt dort weiter und will gezaehlt
   * werden, etwa beim Ausraeumen. Faellt der gewaehlte Ort aus den Optionen,
   * zeigte antds `Select` einen Wert ohne Beschriftung — die Seite behauptete
   * dann einen anderen Ort, als sie zaehlt.
   */
  const waehlbar = schraenke.filter((o) => o.aktiv || o.id === ortId);
  /*
   * ⚠️ `eindeutigeLabels` IST KEIN SCHLIFF, SONDERN EIN RIEGEL (P1-Befund von
   * Codex). Zwei Schraenke duerfen heute gleich heissen; zwei optisch gleiche
   * Zeilen in dieser Auswahl fuehrten dazu, dass jemand den falschen Schrank
   * zaehlt und die Korrektur dorthin bucht — ohne dass die Zahlen daneben es
   * verraten. Die Begruendung steht bei der Funktion.
   *
   * ⚠️ DER WAECHTER TRAEGT `null` UND KEINE KENNUNG (DRK-371). Stuende hier die
   * Zeichenkette `alle`, haette die Auswahl zwei Zeilen mit demselben Wert,
   * sobald ein importierter Schrank so heisst — und der Klick auf den Schrank
   * zaehlte den ganzen Handlager. Den Wert fuer die Auswahl rechnet
   * `zaehlOrtWert` im Formular daraus aus.
   */
  const orte: ZaehlOrt[] = eindeutigeLabels([null, lager.id, ...waehlbar.map((o) => o.id)]
    .map((id) => ({
      id,
      schluessel: zaehlOrtWert(id),
      label: zaehlOrtLabel(id, waehlbar.find((o) => o.id === id)?.name, lager),
    })));

  return (
    <>
      <SeitenKopf
        titel="Inventur"
        // IDA-237 — gekuerzt. Dass gegen den LIVE-Bestand gerechnet wird, ist
        // Sache des Servers (`_actions/inventur.ts`), keine Bedienanleitung;
        // was gebucht wird, zeigt die Abschlussleiste („x von y erfasst").
        beschreibung={zaehlOrtBeschreibung(ortId, ortName, lager)}
        // Wie `BzListe` und `ChecklisteKnopf`: ein antd-`Button` mit `href`, kein
        // `size` (Falle 4). Aeussere Pfadform wie in der Navigation.
        aktionen={<>
          <LagerWahl lager={alle} aktiv={lager.id} />
          <Button href="/verwaltung/inventur/verlauf">Verlauf</Button>
        </>}
      />
      {/*
        ⚠️ `key` IST HIER KEINE FORMSACHE, SONDERN DER RIEGEL GEGEN EINE FALSCHE
        BUCHUNG. Der Zaehlstand lebt als `useState` in der Insel; ein Wechsel des
        Orts laedt nur neue Props nach, React behaelt den Zustand. Ohne `key`
        wanderten in Schrank 1 gezaehlte Werte in die Buchung fuer Schrank 2 —
        gegen dessen Erwartungszahlen, und niemand saehe es. Mit `key` steigt die
        Insel neu ein: leerer Stand, leerer Kommentar.

        ⚠️ UND ER GEHT DESHALB DURCH `zaehlOrtWert` (DRK-371), statt seinen Wert
        selbst zu bauen: ein `ortId ?? "alle"` gaebe dem Schrank mit der Kennung
        `alle` denselben Schluessel wie „ganzer Handlager", und genau dann liefe
        der Riegel leer, den dieser Absatz beschreibt.
      */}
      <InventurForm
        key={`${lager.id}|${zaehlOrtWert(ortId)}`}
        ortId={ortId}
        lagerId={lager.id}
        orte={orte}
        zeilen={inventurZeilen(db, now, bereich, lager.id)}
      />
    </>
  );
}

export default async function InventurSeite({
  searchParams,
}: {
  searchParams: Promise<InventurSuchparameter>;
}) {
  await requireLagerbuchAdmin();
  return inventurSeitenInhalt(getDb(), new Date(), await searchParams);
}

export const metadata = { title: "Inventur" };
