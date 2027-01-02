"use client";

import { useState } from "react";
import { Button } from "antd";
import { aussondern, aussondernSammel, aussondernZuruecknehmen } from "../../../_actions/aussondern";
import type { LagerId } from "../../../_lib/konstanten";
import type { AblaufZeile } from "../../../_lib/lesepfade/ablauf";
import { trifft } from "../../../_lib/suche";
import { Gruppe, Leiste, Nichts, Zeile } from "../../../_ui/fachblatt/Liste";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useTat, type Tat } from "../../../_ui/useTat";

const neben = (z: AblaufZeile) => [z.ort, z.zusatz].filter(Boolean).join(", ");

const zuruecknehmen = (buchungIds: string[]) => (buchungIds.length > 0 ? () => aussondernZuruecknehmen({ buchungIds }) : null);

/** Zeilen mit „Aussondern“; die Meldung samt „Rückgängig“ steht bei dem, der die Zeilen zeigt. */
export function AblaufZeilen({ zeilen, lagerId, tat: { laeuft, tue } }: { zeilen: AblaufZeile[]; lagerId: LagerId; tat: Tat }) {
  function eine(z: AblaufZeile): void {
    tue(
      () => aussondern({ ...z.raus!, lagerId, kommentar: ["Verfallskontrolle", z.zusatz].filter(Boolean).join(", ") }),
      `${z.menge} ${z.name} ausgesondert`,
      (w) => zuruecknehmen(w.buchungIds),
    );
  }

  return zeilen.map((z) => (
    <Zeile
      key={z.id} id={z.id} name={z.name} neben={neben(z)} offen={z.hinweis} wert={z.abgelaufen ? `abgelaufen ${z.datum}` : `läuft ${z.datum} ab`} rot={z.abgelaufen}
      klein={z.menge} href={z.href ?? `/verwaltung/artikel?artikel=${encodeURIComponent(z.artikelId)}`}
    >
      {z.raus ? <Button disabled={laeuft} aria-label={`${z.name}, ${neben(z)} aussondern`} onClick={() => eine(z)}>Aussondern</Button> : null}
    </Zeile>
  ));
}

/** Was abläuft, im Lager und auf den Einheiten (`_lib/lesepfade/ablauf.ts`). */
export function AblaufListe({ zeilen, lagerId }: { zeilen: AblaufZeile[]; lagerId: LagerId }) {
  const [suche, setSuche] = useState("");
  const tat = useTat();
  const { laeuft, tue, leiste } = tat;
  const gezeigt = zeilen.filter((z) => trifft(`${z.name} ${neben(z)}`, suche));
  const abgelaufen = gezeigt.filter((z) => z.abgelaufen);
  const bald = gezeigt.filter((z) => !z.abgelaufen);
  const raus = abgelaufen.filter((z) => z.raus !== null);


  function alle(): void {
    const jeCharge = new Map<string, string[]>();
    for (const { raus: r } of raus) jeCharge.set(r!.chargeId, [...(jeCharge.get(r!.chargeId) ?? []), r!.lagerortId]);
    tue(
      () => aussondernSammel({ lagerId, chargen: [...jeCharge].map(([chargeId, lagerortIds]) => ({ chargeId, lagerortIds })) }),
      (w) => {
        const rest = w.uebersprungen.length;
        return `${w.buchungIds.length} abgelaufene ausgesondert${rest > 0 ? `, ${rest} nicht mehr da` : ""}`;
      },
      (w) => zuruecknehmen(w.buchungIds),
    );
  }


  return (
    <>
      {zeilen.length > 0 ? <Leiste><Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel, Ort oder Charge" breite={400} /></Leiste> : null}
      {abgelaufen.length > 0 ? (
        <Gruppe
          titel="Abgelaufen"
          tat={raus.length > 1 ? <Button disabled={laeuft} onClick={alle}>{`Alle ${raus.length} im Lager aussondern`}</Button> : null}
        >
          <AblaufZeilen zeilen={abgelaufen} lagerId={lagerId} tat={tat} />
        </Gruppe>
      ) : null}
      {bald.length > 0 ? <Gruppe titel="Läuft bald ab"><AblaufZeilen zeilen={bald} lagerId={lagerId} tat={tat} /></Gruppe> : null}
      {gezeigt.length === 0 ? <Nichts>{zeilen.length === 0 ? "Nichts läuft ab" : "Kein Treffer"}</Nichts> : null}
      {leiste}
    </>
  );
}
