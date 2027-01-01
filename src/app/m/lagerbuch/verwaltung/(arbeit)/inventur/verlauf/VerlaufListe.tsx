"use client";

import { useState } from "react";
import { trifft } from "../../../../_lib/suche";
import { Gruppe, Leiste, Nichts, Stueckweise, Zeile } from "../../../../_ui/fachblatt/Liste";
import { Suchfeld } from "../../../../_ui/Suchfeld";

export type VerlaufZeile = {
  id: string; href: string; umfang: string; neben: string; positionen: number; abweichungen: number;
};

/** Die abgeschlossenen Inventuren, neueste zuerst. */
export function VerlaufListe({ zeilen, begrenzt }: { zeilen: VerlaufZeile[]; begrenzt: boolean }) {
  const [suche, setSuche] = useState("");
  const sichtbar = zeilen.filter((z) => trifft(`${z.umfang} ${z.neben}`, suche));
  if (zeilen.length === 0) return <Nichts>Noch keine Inventur</Nichts>;
  return (
    <>
      <Leiste><Suchfeld wert={suche} onWert={setSuche} platzhalter="Ort, Person oder Kommentar" breite={400} /></Leiste>
      {sichtbar.length === 0 ? <Nichts>Kein Treffer</Nichts> : (
        <Gruppe>
          <Stueckweise zeilen={sichtbar}>
            {(z) => (
              <Zeile
                key={z.id} id={z.id} name={z.umfang} neben={z.neben} href={z.href}
                wert={z.abweichungen === 0 ? "stimmt" : z.abweichungen === 1 ? "1 Abweichung" : `${z.abweichungen} Abweichungen`}
                klein={z.positionen === 1 ? "1 Artikel gezählt" : `${z.positionen} Artikel gezählt`}
              />
            )}
          </Stueckweise>
        </Gruppe>
      )}
      {begrenzt ? <Nichts>{`Die neuesten ${zeilen.length} Inventuren`}</Nichts> : null}
    </>
  );
}
