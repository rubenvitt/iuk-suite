"use client";

import { useState } from "react";
import { Button } from "antd";
import { bucheInEntnahmebox } from "../../../_actions/entnahmebox";
import type { ActionErgebnis } from "../../../_lib/actionErgebnis";
import { fmtVerfall } from "../../../_lib/format";
import { BUCHUNG_MENGE_MAX } from "../../../_lib/grenzen";
import type { BoxPosten } from "../../../_lib/lesepfade/entnahmebox";
import { Blatt } from "../../../_ui/fachblatt/Blatt";
import { Gruppe, Leiste, Nichts, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { Zaehler } from "../../../_ui/fachblatt/Zaehler";
import s from "../../../_ui/fachblatt/fachblatt.module.css";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import { Pillen } from "../../../_ui/Pillen";
import { useTat } from "../../../_ui/useTat";
import { useUrlFilter } from "../../../_ui/useUrlFilter";

/** Die Entnahmebox aus Sicht der Verwaltung: was liegt drin, was kam zuletzt, und hineinlegen. */
export type EinheitOption = { id: string; name: string; aktiv: boolean };
export type ZugangZeile = {
  buchungId: string; zeit: string; artikelName: string; menge: number; einheit: string; herkunft: string | null; wer: string;
};

const ZUERST_ABLAUFEND = "";

function Hineinlegen({ einheiten, gewaehlt, posten, onEinheit, onZu, tat }: {
  einheiten: EinheitOption[]; gewaehlt: EinheitOption | null; posten: BoxPosten[];
  onEinheit: (id: string) => void; onZu: () => void; tat: ReturnType<typeof useTat>;
}) {
  const [artikelId, setArtikelId] = useState<string | null>(null);
  const [chargeId, setChargeId] = useState(ZUERST_ABLAUFEND);
  const [menge, setMenge] = useState(1);
  const teil = posten.find((p) => p.artikelId === artikelId) ?? null;
  const da = !teil ? 0 : chargeId ? teil.chargen.find((c) => c.id === chargeId)?.rest ?? 0 : teil.menge;
  const grenze = Math.min(da, BUCHUNG_MENGE_MAX);
  const waehle = (id: string | null) => { setArtikelId(id); setChargeId(ZUERST_ABLAUFEND); setMenge(1); };

  function buche(): void {
    if (!gewaehlt || !teil || grenze <= 0) return;
    const anzahl = Math.min(menge, grenze);
    tat.tue(
      async (): Promise<ActionErgebnis<{ gebucht: number }>> => {
        const r = await bucheInEntnahmebox({ fahrzeugId: gewaehlt.id, artikelId: teil.artikelId, menge: anzahl, chargeId: chargeId || null });
        return r.ok ? { ok: true, wert: r.wert } : { ok: false, fehler: r.text };
      },
      (w) => `${w.gebucht} ${teil.artikelName} aus ${gewaehlt.name} in der Box`,
    );
    waehle(null);
  }

  return (
    <Blatt titel="In die Box legen" onZu={onZu}>
      <div className={s.wahlen}>
        <h3>Aus</h3>
        <Pillen
          name="Einheit" wert={gewaehlt?.id ?? null}
          werte={einheiten.map((e) => ({ wert: e.id, text: e.aktiv ? e.name : `${e.name}, außer Dienst` }))}
          onWert={(id) => { waehle(null); onEinheit(id); }}
        />
      </div>
      {gewaehlt && posten.length === 0 ? <Nichts>{`In ${gewaehlt.name} ist nichts gebucht`}</Nichts> : null}
      {gewaehlt && posten.length > 0 ? (
        <div>
          {posten.map((p) => (
            <Zeile key={p.artikelId} name={p.artikelName} wert={`${p.menge} ${p.einheit}`} an={p.artikelId === artikelId} onAn={() => waehle(p.artikelId === artikelId ? null : p.artikelId)} />
          ))}
        </div>
      ) : null}
      {teil && teil.chargen.length > 1 ? (
        <div className={s.wahlen}>
          <h3>Charge</h3>
          <Pillen
            name="Charge" wert={chargeId}
            werte={[{ wert: ZUERST_ABLAUFEND, text: "Zuerst ablaufende" }, ...teil.chargen.map((c) => ({ wert: c.id, text: `${c.chargenNr}, ${fmtVerfall(c.verfall)}` }))]}
            onWert={(w) => { setChargeId(w); setMenge(1); }}
          />
        </div>
      ) : null}
      {teil ? (
        <div className={s.schalterZeile}>
          <Zaehler wert={Math.min(menge, Math.max(grenze, 1))} max={Math.max(grenze, 1)} name="Menge" sofort onWert={setMenge} />
          <Button type="primary" loading={tat.laeuft} disabled={grenze <= 0} data-rolle="box-buchen" onClick={buche}>In die Box legen</Button>
        </div>
      ) : null}
    </Blatt>
  );
}

export function BoxAnsicht({ nimmtAuf, einheiten, gewaehltId, quellPosten, inhalt, zugaenge }: {
  nimmtAuf: boolean;
  einheiten: EinheitOption[];
  /** Aus `?von=`: der Server liest den Bestand dieser Einheit. */
  gewaehltId: string;
  quellPosten: BoxPosten[];
  inhalt: BoxPosten[];
  zugaenge: ZugangZeile[];
}) {
  const setzeUrl = useUrlFilter();
  const tat = useTat();
  const [offen, setOffen] = useState(gewaehltId !== "");
  return (
    <>
      <Leiste>
        <Taten>
          {inhalt.length > 0 ? <LinkKnopf href="/auffuellen/box">Einräumen</LinkKnopf> : null}
          {nimmtAuf ? <Button onClick={() => setOffen(true)}>In die Box legen</Button> : null}
        </Taten>
      </Leiste>
      {inhalt.length > 0 ? (
        <Gruppe titel="In der Box">
          {inhalt.map((p) => {
            const alt = p.gemeldet?.abgelaufen ? p.gemeldet.text : p.chargen.find((c) => c.text.startsWith("abgelaufen"))?.text;
            return (
              <Zeile
                key={p.artikelId} id={p.artikelId} name={p.artikelName}
                neben={p.chargen.map((c) => `${c.rest} ${c.chargenNr}, ${fmtVerfall(c.verfall)}`).join("; ") || null}
                wert={`${p.menge} ${p.einheit}`} klein={alt ?? p.gemeldet?.text} kleinRot={alt !== undefined}
              />
            );
          })}
        </Gruppe>
      ) : <Nichts>Die Box ist leer</Nichts>}
      {zugaenge.length > 0 ? (
        <Gruppe titel="Zuletzt hineingelegt">
          {zugaenge.map((z) => (
            <Zeile key={z.buchungId} id={z.buchungId} name={z.artikelName} neben={[z.herkunft ? `aus ${z.herkunft}` : null, z.wer].filter(Boolean).join(", ")} wert={`${z.menge} ${z.einheit}`} klein={z.zeit} />
          ))}
        </Gruppe>
      ) : null}
      {offen && nimmtAuf ? (
        <Hineinlegen
          einheiten={einheiten} gewaehlt={einheiten.find((e) => e.id === gewaehltId) ?? null} posten={quellPosten} tat={tat}
          onEinheit={(von) => setzeUrl({ von })} onZu={() => { setOffen(false); setzeUrl({ von: "" }); }}
        />
      ) : null}
      {tat.leiste}
    </>
  );
}
