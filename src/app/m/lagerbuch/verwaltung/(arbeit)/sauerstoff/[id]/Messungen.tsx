"use client";

import { useState } from "react";
import { Gruppe, Nichts, Stueckweise, Zeile } from "../../../../_ui/fachblatt/Liste";
import { Pillen } from "../../../../_ui/Pillen";

export type MessungAnzeige = {
  id: string; wann: string; druckBar: number; ausCheck: boolean; wer: string; kommentar: string | null;
};
type Herkunft = "alle" | "check" | "hand";

/** Der Verlauf der Messungen einer Flasche, neueste zuerst. */
export function Messungen({ zeilen }: { zeilen: readonly MessungAnzeige[] }) {
  const [herkunft, setHerkunft] = useState<Herkunft>("alle");
  const sichtbar = zeilen.filter((z) => herkunft === "alle" || z.ausCheck === (herkunft === "check"));
  const beides = zeilen.some((z) => z.ausCheck) && zeilen.some((z) => !z.ausCheck);
  return (
    <Gruppe
      titel="Messungen"
      tat={beides ? (
        <Pillen<Herkunft>
          name="Herkunft" wert={herkunft} onWert={setHerkunft}
          werte={[{ wert: "alle", text: "Alle" }, { wert: "check", text: "Beim Check" }, { wert: "hand", text: "Von Hand" }]}
        />
      ) : null}
    >
      {sichtbar.length === 0 ? <Nichts>Noch keine Messung</Nichts> : (
        <Stueckweise zeilen={sichtbar}>
          {(z) => (
            <Zeile
              key={z.id} id={z.id} name={`${z.druckBar} bar`} neben={`${z.ausCheck ? "beim Check, " : ""}${z.wer}`}
              offen={z.kommentar} wert={z.wann}
            />
          )}
        </Stueckweise>
      )}
    </Gruppe>
  );
}
