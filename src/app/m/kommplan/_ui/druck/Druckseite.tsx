import "./druck.css";
import { svgDateiname } from "../../_lib/dateiname";
import type { Blatt, Papierformat } from "../../_lib/layout/typen";
import type { Rahmen } from "../zeichnung/Blatt";
import { Druckblaetter } from "../zeichnung/Druckblaetter";
import type { Symbolsatz } from "../zeichnung/Symbole";
import { Drucken } from "./Drucken";
import { SvgHerunterladen } from "./SvgHerunterladen";

/** Was eine Druckroute braucht — gebaut von `_lib/druckdaten.ts`, gleich für intern und Token. */
export interface DruckseiteDaten {
  format: Papierformat; blaetter: Blatt[] | null; rahmen: Rahmen; symbole: Symbolsatz; qrSatz: string | null;
  /** Nur intern (Entscheidung 15): Titel und Tag für den Dateinamen; `null` = kein SVG-Knopf (Token-Druck). */
  /** Nur intern: die Stellen zur Wahl und die gerade ausgeblendeten; `null` = keine Auswahl (Token-Druck). */
  auswahl: { stellen: { id: string; titel: string; tiefe: number }[]; aus: string[] } | null;
  svgExport: { titel: string; tag: string } | null;
}

/**
 * DIE DRUCKSEITE für vier Routen (intern/Token × A4/A3; Umsetzungsplan Phase 5, Entscheidung 13): jedes Blatt als
 * Vektor-SVG in Originalgröße, „Als PDF sichern" im Druckdialog liefert das PDF (Spec §8.1). KEIN Riegel hier — die
 * Routen riegeln (`riegel.test.ts`). Keine Hülle (sie druckte mit, Phase-1-Abweichung 6), kein antd außer in der
 * Client-Insel `Drucken`. Die Schrift kommt als Prop: `next/font` gehört in die Route, nicht in eine testbare Komponente.
 */
export function Druckseite({ daten, schrift, automatisch = true }: { daten: DruckseiteDaten; schrift: { familie: string; klasse: string }; automatisch?: boolean }) {
  if (!daten.blaetter) {
    return <main className="kp-druck" data-format={daten.format}><p>Dieser Plan lässt sich nicht lesen.</p></main>;
  }
  return (
    <main className={`kp-druck ${schrift.klasse}`} data-format={daten.format}>
      <Drucken automatisch={automatisch} />
      {daten.auswahl && daten.auswahl.stellen.length > 1 ? (
        <details className="noprint kp-druck-auswahl" open={daten.auswahl.aus.length > 0}>
          <summary>Stellen für den Druck auswählen</summary>
          <form method="get">
            <p>Abgewählte Stellen werden samt allem darunter nicht gedruckt. Der Plan selbst bleibt unverändert.</p>
            <ul>
              {daten.auswahl.stellen.map((s) => (
                <li key={s.id} style={{ marginInlineStart: s.tiefe * 16 }}>
                  <label><input type="checkbox" name="aus" value={s.id} defaultChecked={daten.auswahl!.aus.includes(s.id)} /> nicht drucken: {s.titel || "(ohne Titel)"}</label>
                </li>
              ))}
            </ul>
            <button type="submit">Vorschau aktualisieren</button>
          </form>
        </details>
      ) : null}
      {daten.qrSatz ? <p className="noprint kp-druck-qr-satz" data-qr-satz="">{daten.qrSatz}</p> : null}
      <Druckblaetter format={daten.format} blaetter={daten.blaetter} rahmen={daten.rahmen} symbole={daten.symbole} schrift={schrift.familie}
        vorBlatt={daten.svgExport ? (b) => (
          <div className="noprint kp-blatt-werkzeug">
            <SvgHerunterladen nummer={b.nummer} von={b.von}
              dateiname={svgDateiname({ titel: daten.svgExport!.titel, tag: daten.svgExport!.tag, blatt: b.nummer, von: b.von, format: daten.format })} />
          </div>
        ) : undefined} />
    </main>
  );
}
