"use client";

import { versorgungslagerSetzen } from "../../../../_actions/lager";
import type { LagerId } from "../../../../_lib/konstanten";
import { Pillen } from "../../../../_ui/Pillen";
import { useTat } from "../../../../_ui/useTat";

/** IDA-443: aus welchem Lager die Einheit aufgefüllt wird. */
export function VersorgungsWahl({ einheitId, aktuell, lager }: {
  einheitId: string; aktuell: LagerId; lager: { id: LagerId; name: string }[];
}) {
  const tat = useTat();
  return (
    <>
      <Pillen<LagerId>
        name="Versorgt aus" wert={aktuell} disabled={tat.laeuft} werte={lager.map((l) => ({ wert: l.id, text: l.name }))}
        onWert={(lagerId) => {
          if (lagerId === aktuell) return;
          tat.tue(
            () => versorgungslagerSetzen({ einheitId, lagerId }), `Wird jetzt aus ${lager.find((l) => l.id === lagerId)?.name} aufgefüllt`,
            () => () => versorgungslagerSetzen({ einheitId, lagerId: aktuell }),
          );
        }}
      />
      {tat.leiste}
    </>
  );
}
