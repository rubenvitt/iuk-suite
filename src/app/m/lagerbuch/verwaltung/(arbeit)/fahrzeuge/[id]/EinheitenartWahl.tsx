"use client";

import { setEinheitenart } from "../../../../_actions/fahrzeuge";
import { EINHEITENARTEN, EINHEITENART_LABEL, type Einheitenart } from "../../../../_lib/konstanten";
import { Pillen } from "../../../../_ui/Pillen";
import { useTat } from "../../../../_ui/useTat";

/** Fahrzeug oder Tasche. Der angezeigte Wert ist der vom Server. */
export function EinheitenartWahl({ id, einheitenart }: { id: string; einheitenart: Einheitenart | null }) {
  const tat = useTat();
  return (
    <>
      <Pillen<Einheitenart>
        name="Art" wert={einheitenart} disabled={tat.laeuft}
        werte={EINHEITENARTEN.map((art) => ({ wert: art, text: EINHEITENART_LABEL[art] }))}
        onWert={(art) => {
          if (art === einheitenart) return;
          tat.tue(
            () => setEinheitenart({ id, einheitenart: art }), `Jetzt: ${EINHEITENART_LABEL[art]}`,
            () => (einheitenart === null ? null : () => setEinheitenart({ id, einheitenart })),
          );
        }}
      />
      {tat.leiste}
    </>
  );
}
