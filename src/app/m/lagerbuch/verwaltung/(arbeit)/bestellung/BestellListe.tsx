"use client";

import { useState } from "react";
import { Button, Input, Modal } from "antd";
import { blatt } from "@/core/export";
import { xlsxHerunterladen } from "@/core/export/client";
import { markiereBestellt } from "../../../_actions/bestellung";
import { BESTELL_BLATTNAME, BESTELL_DATEINAME, BESTELL_FEHLERTEXT, BESTELL_SPALTEN } from "../../../_lib/bestellExport";
import { bestellListeText } from "../../../_lib/bestellText";
import type { LagerId } from "../../../_lib/konstanten";
import { trifft } from "../../../_lib/suche";
import { Gruppe, Leiste, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { Ikone } from "../../../_ui/ikonen";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useTat, type Tat } from "../../../_ui/useTat";

/** Was nachbestellt werden muss. Serialisierbar: das Datum ist vorformatiert (Falle 9). */
export type BestellAnzeigeZeile = {
  id: string;
  name: string;
  einheit: string;
  fach: string;
  bestand: number;
  mindestbestand: number;
  vorschlag: number;
  bestellt: boolean;
  bestelltSeitText: string | null;
  wareOffenbarDa: boolean;
};

const KOPIEREN_FEHLER = "Das Kopieren hat nicht geklappt. Markier den Text und kopier ihn von Hand.";

const merker = ({ tue }: Tat, lagerId?: LagerId) => {
  return (ziele: BestellAnzeigeZeile[], an: boolean): void => {
    const setze = (wert: boolean) => () => markiereBestellt({
      artikelIds: ziele.map((z) => z.id), bestellt: wert, ...(lagerId ? { lagerId } : {}),
    });
    const wer = ziele.length === 1 ? ziele[0]!.name : `${ziele.length} Artikel`;
    tue(setze(an), `${wer}: ${an ? "bestellt" : "wieder offen"}`, () => setze(!an));
  };
};

/** Zeilen mit „Bestellt“; die Meldung samt „Rückgängig“ steht bei dem, der die Zeilen zeigt. */
export function BestellZeilen({ zeilen, lagerId, tat }: { zeilen: BestellAnzeigeZeile[]; lagerId?: LagerId; tat: Tat }) {
  const merken = merker(tat, lagerId);
  return zeilen.map((z) => (
    <Zeile
      key={z.id} id={z.id} name={z.name} neben={`${z.bestand} von mindestens ${z.mindestbestand}`}
      offen={z.wareOffenbarDa ? "Ware ist da" : null}
      wert={`${z.vorschlag} ${z.einheit}`.trim()} klein={z.bestellt && z.bestelltSeitText ? `seit ${z.bestelltSeitText}` : undefined}
      href={`/verwaltung/artikel?artikel=${encodeURIComponent(z.id)}`}
    >
      <Button
        disabled={tat.laeuft} aria-label={`${z.name} ${z.bestellt ? (z.wareOffenbarDa ? "erledigt" : "wieder offen") : "ist bestellt"}`}
        onClick={() => merken([z], !z.bestellt)}
      >
        {z.bestellt ? (z.wareOffenbarDa ? "Erledigt" : "Doch nicht") : "Bestellt"}
      </Button>
    </Zeile>
  ));
}

export function BestellListe({ zeilen, lagerId }: { zeilen: BestellAnzeigeZeile[]; lagerId?: LagerId }) {
  const tat = useTat();
  const { laeuft, sage, leiste } = tat;
  const [suche, setSuche] = useState("");
  const [abschrift, setAbschrift] = useState(false);
  const gezeigt = zeilen.filter((z) => trifft(`${z.name} ${z.fach}`, suche));
  const offen = gezeigt.filter((z) => !z.bestellt);
  const bestellt = gezeigt.filter((z) => z.bestellt);

  const merken = merker(tat, lagerId);

  function kopieren(): void {
    // Ohne HTTPS gibt es keine Zwischenablage; dann steht der Text zum Markieren da.
    if (!navigator.clipboard?.writeText) { setAbschrift(true); return; }
    navigator.clipboard.writeText(bestellListeText(zeilen))
      .then(() => sage("Liste kopiert"))
      .catch(() => { setAbschrift(true); sage(KOPIEREN_FEHLER, true); });
  }

  function excel(): void {
    void xlsxHerunterladen(BESTELL_DATEINAME, [blatt(BESTELL_BLATTNAME, BESTELL_SPALTEN, zeilen)])
      .catch(() => sage(BESTELL_FEHLERTEXT, true));
  }


  return (
    <>
      {zeilen.length > 0 ? (
        <Leiste>
          <Suchfeld wert={suche} onWert={setSuche} platzhalter="Artikel oder Fach" breite={400} />
          <Taten>
            <Button data-testid="lb-kopieren" icon={<Ikone name="kopieren" groesse={16} />} disabled={zeilen.every((z) => z.bestellt)} onClick={kopieren}>Liste kopieren</Button>
            <Button data-testid="lb-excel" icon={<Ikone name="tabelle" groesse={16} />} onClick={excel}>Excel-Liste</Button>
          </Taten>
        </Leiste>
      ) : null}
      {offen.length > 0 ? (
        <Gruppe titel="Zu bestellen" tat={offen.length > 1 ? <Button disabled={laeuft} onClick={() => merken(offen, true)}>{`Alle ${offen.length} bestellt`}</Button> : null}>
          <BestellZeilen zeilen={offen} lagerId={lagerId} tat={tat} />
        </Gruppe>
      ) : null}
      {bestellt.length > 0 ? <Gruppe titel="Bestellt"><BestellZeilen zeilen={bestellt} lagerId={lagerId} tat={tat} /></Gruppe> : null}
      {gezeigt.length === 0 ? <Nichts>{zeilen.length === 0 ? "Nichts zu bestellen" : "Kein Treffer"}</Nichts> : null}
      <Modal open={abschrift} onCancel={() => setAbschrift(false)} footer={null} title="Bestellliste">
        <Input.TextArea readOnly autoFocus rows={8} aria-label="Bestellliste" value={bestellListeText(zeilen)} onFocus={(e) => e.currentTarget.select()} />
      </Modal>
      {leiste}
    </>
  );
}
