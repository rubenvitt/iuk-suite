"use client";

import { useId, useState } from "react";
import { Button, Select } from "antd";
import { baueBaum, tiefensuche } from "../../_lib/plan/baum";
import { ART_NAME, type PlanInhalt, type Stelle } from "../../_lib/plan/schema";
import { querverbindungenVon, trenneQuer, verbindeQuer } from "../../_lib/plan/verbindungen";
import type { Aendere } from "./aendere";
import { NeueVerbindung } from "./NeueVerbindung";

/** Zusätzliche Verbindungen zu beliebigen Stellen (IDA-556); sie stehen an beiden Enden in der Liste. */
export function WeitereVerbindungen({ inhalt, stelle, aendere }: { inhalt: PlanInhalt; stelle: Stelle; aendere: Aendere }) {
  const basis = useId();
  const [nach, setNach] = useState<string | undefined>();
  const [verbindungId, setVerbindungId] = useState<string | undefined>();
  const [neu, setNeu] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const titel = (id: string) => inhalt.stellen.find((s) => s.id === id)?.titel.trim() || "(ohne Titel)";
  const verbindung = (id: string) => { const v = inhalt.verbindungen.find((x) => x.id === id); return v ? `${v.bezeichnung} · ${ART_NAME[v.art]}` : ""; };
  // Nach Rückgängig kann ein gewähltes Ziel oder eine gewählte Verbindung fehlen — dann gilt die Wahl nicht mehr.
  const ziel = inhalt.stellen.some((s) => s.id === nach) ? nach : undefined;
  const ueber = inhalt.verbindungen.some((v) => v.id === verbindungId) ? verbindungId : undefined;
  const fertig = (f: string | null) => { setFehler(f); if (f === null) { setNach(undefined); setVerbindungId(undefined); setNeu(false); } };

  return (
    <fieldset className="kp-abschnitt" data-weitere-verbindungen="">
      <legend>Weitere Verbindungen</legend>
      <p className="kp-hilfe">Zu jeder anderen Stelle im Plan, im Diagramm gestrichelt.</p>
      {querverbindungenVon(inhalt, stelle.id).map(({ quer, gegen }) => (
        <div key={`${quer.von}~${quer.nach}~${quer.verbindungId}`} className="kp-quer">
          <span>{titel(gegen)} <span className="kp-hilfe">über {verbindung(quer.verbindungId)}</span></span>
          <Button aria-label={`Verbindung zu ${titel(gegen)} über ${verbindung(quer.verbindungId)} entfernen`} onClick={() => setFehler(aendere((p) => trenneQuer(p, quer)))}>Entfernen</Button>
        </div>
      ))}
      <label className="kp-feldname" htmlFor={`${basis}-nach`}>Verbinden mit</label>
      <Select id={`${basis}-nach`} popupMatchSelectWidth={false} value={ziel} placeholder="Stelle wählen" onChange={(v: string) => setNach(v)}
        options={tiefensuche(baueBaum(inhalt)).filter((s) => s.id !== stelle.id).map((s) => ({
          value: s.id, label: s.eltern === null ? titel(s.id) : `${titel(s.id)} · bei ${titel(s.eltern)}`, // gleiche Titel sind häufig („EA 1")
        }))} />
      <label className="kp-feldname" htmlFor={`${basis}-ueber`}>Über</label>
      <div className="kp-zeile">
        <Select id={`${basis}-ueber`} popupMatchSelectWidth={false} value={ueber} placeholder="Verbindung wählen" onChange={(v: string) => { setVerbindungId(v); setNeu(false); }}
          options={inhalt.verbindungen.map((v) => ({ value: v.id, label: verbindung(v.id) }))} />
        <Button onClick={() => setNeu(true)} disabled={neu}>Verbindung neu anlegen</Button>
      </div>
      {neu ? (
        <NeueVerbindung inhalt={inhalt} gesperrt={ziel === undefined} verbinde={(op) => fertig(aendere((p) => {
          const r = op(p);
          return verbindeQuer(r.inhalt, { von: stelle.id, nach: ziel!, verbindungId: r.verbindungId });
        }))} />
      ) : (
        <Button disabled={ziel === undefined || ueber === undefined}
          onClick={() => fertig(aendere((p) => verbindeQuer(p, { von: stelle.id, nach: ziel!, verbindungId: ueber! })))}>Verbinden</Button>
      )}
      {fehler ? <p className="kp-feldfehler" role="status">{fehler}</p> : null}
    </fieldset>
  );
}
