"use client";

import { useRef, useState } from "react";
import { checkGeraetZuCode, type CheckScanTreffer } from "../_actions/check";
import { BarcodeScanner } from "./BarcodeScanner";
import { Ikone } from "./ikonen";
import s from "./helfer.module.css";

/**
 * IDA-447 — „GERÄT SCANNEN“ IM GERÄTESCHRITT. Scannen geht, muss aber nicht (Entscheidung
 * 05.12.2026): der Knopf öffnet die Kamera (oder das Tippfeld darunter), ein Treffer schließt sie
 * wieder und geht an den Check — was er bedeutet, entscheidet `onTreffer` dort.
 *
 * ⚠️ DIE ACTION WIRD HIER IMPORTIERT, NICHT ALS PROP GEREICHT (Falle 9). Der Scanner selbst bekommt
 * nur eine Hülle (`zuBarcode`), die das volle Ergebnis bis zum Treffer festhält: `BarcodeScanner`
 * kennt nur `{ id }`, der Check braucht „hier“ oder „fremd“.
 */
export function CheckGeraetScan({
  fahrzeugId,
  onTreffer,
}: {
  fahrzeugId: string;
  onTreffer: (t: CheckScanTreffer) => void;
}) {
  const [offen, setOffen] = useState(false);
  /** Neu gemountet je Öffnen: nach einem Treffer hält der Scanner still, bis er neu startet. */
  const [runde, setRunde] = useState(0);
  /** Das volle Ergebnis der letzten Suche — ein Ref, weil `onTreffer` im selben Takt danach kommt. */
  const letzterTreffer = useRef<CheckScanTreffer | null>(null);

  if (!offen) {
    return (
      <button
        type="button"
        className={`${s.knopf} ${s.knopfGeist}`}
        data-rolle="geraet-scannen"
        onClick={() => { setRunde((n) => n + 1); setOffen(true); }}
      >
        <Ikone name="scannen" groesse={18} /> Gerät scannen
      </button>
    );
  }
  return (
    <div className={`${s.karte} ${s.kartePad}`} data-rolle="geraet-scanner">
      <BarcodeScanner
        key={runde}
        zuBarcode={async (code) => {
          const r = await checkGeraetZuCode({ fahrzeugId, code });
          // Ein gescheiterter Riegel gehört in den catch-Zweig des Scanners („Suche fehlgeschlagen“).
          if (!r.ok) throw new Error(r.text);
          letzterTreffer.current = r.wert;
          return r.wert ? { id: r.wert.geraet.id } : null;
        }}
        onTreffer={() => {
          setOffen(false);
          if (letzterTreffer.current) onTreffer(letzterTreffer.current);
        }}
      />
      <button
        type="button"
        className={`${s.knopf} ${s.knopfGeist}`}
        data-rolle="geraet-scannen-schliessen"
        onClick={() => setOffen(false)}
      >
        Schließen
      </button>
    </div>
  );
}
