"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { FACH_BREITE_MM, FACH_HOEHE_MM, FACH_MAX_PT, FACH_MIN_PT } from "../../../_lib/fachEtikettMasse";

/**
 * Der Name, so groß er ins Etikett passt. Gemessen statt aus einer Tabelle: die Karte hat am Schirm und auf Papier
 * dieselben Maße in mm, also stimmt die Schrift für beide.
 */
function Fachname({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let weg = false;
    const messen = () => {
      const text = ref.current;
      if (weg || !text) return;
      const feld = text.parentElement!;
      let pt = FACH_MAX_PT;
      const passt = () => {
        text.style.fontSize = `${pt}pt`;
        return text.scrollWidth <= feld.clientWidth && text.scrollHeight <= feld.clientHeight;
      };
      while (!passt() && pt > FACH_MIN_PT) pt -= 1;
      text.classList.toggle("lb-fachNameGekuerzt", pt === FACH_MIN_PT);
    };
    // Vor der Hausschrift gemessen, wäre die Breite die der Ersatzschrift.
    if (document.fonts) void document.fonts.ready.then(messen);
    else messen();
    return () => { weg = true; };
  }, [name]);
  return <span className="lb-fachFeld"><span ref={ref} className="lb-fachName">{name}</span></span>;
}

/** Auswahl und Bedienung wie bei den Ortsetiketten (`OrtsetikettenBogen.tsx`, dort auch die Gründe für die nackte Checkbox). */
export function FachetikettenBogen({ faecher }: { faecher: string[] }) {
  const [gewaehlt, setGewaehlt] = useState(() => new Set(faecher));
  const umschalten = (fach: string) => setGewaehlt((alt) => {
    const neu = new Set(alt);
    if (!neu.delete(fach)) neu.add(fach);
    return neu;
  });

  return (
    <>
      <div className="lb-nichtDrucken" style={{ display: "flex", flexWrap: "wrap", gap: SPACE.sm, marginBottom: SPACE.sm }}>
        <Button onClick={() => setGewaehlt(new Set(faecher))}>Alle</Button>
        <Button onClick={() => setGewaehlt(new Set())}>Keine</Button>
        <Button type="primary" disabled={gewaehlt.size === 0} onClick={() => window.print()}>Drucken ({gewaehlt.size})</Button>
      </div>
      <p className="lb-nichtDrucken" data-testid="lb-fach-format" style={{ marginTop: 0 }}>
        Ein Etikett je Fach, {FACH_BREITE_MM} × {FACH_HOEHE_MM} mm, für die 62-mm-Rolle (zum Beispiel Brother QL-800). Wähle im
        Druckdialog den Etikettendrucker, Papier {FACH_BREITE_MM} × {FACH_HOEHE_MM} mm und 100 %.
      </p>
      <div className="lb-fachbogen">
        {faecher.map((fach) => (
          <label key={fach} className={gewaehlt.has(fach) ? "lb-fachkarte" : "lb-fachkarte lb-fachkarteAbgewaehlt"}>
            <input
              type="checkbox"
              className="lb-fachWahl lb-nichtDrucken"
              checked={gewaehlt.has(fach)}
              onChange={() => umschalten(fach)}
              aria-label={`${fach} drucken`}
            />
            <Fachname name={fach} />
          </label>
        ))}
      </div>
    </>
  );
}
