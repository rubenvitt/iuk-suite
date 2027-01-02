"use client";

import { useId, useState } from "react";
import { Button, Select } from "antd";
import { BIB_OPTION, bibVerbindungenFuerPlan, verbindeMitBibVerbindung } from "../../_lib/plan/bibliothek";
import { aendereStelle } from "../../_lib/plan/operationen";
import { ART_NAME, GRENZE, type PlanInhalt, type Stelle } from "../../_lib/plan/schema";
import type { Aendere } from "./aendere";
import { useBibliothek } from "./bibliothekKontext";
import { neueId } from "./ids";
import { NeueVerbindung } from "./NeueVerbindung";

const KEINE = "~keine";

/**
 * „Verbindung zur Elternstelle" (Spec §6.4): vorhandene wählen oder neu eintippen (Bezeichnung + Art).
 * Dazu die Kanäle der Stelle ohne Gegenstelle (Phase-1-Abweichung 12, Entscheidung 10).
 */
export function VerbindungWahl({ inhalt, stelle, aendere }: { inhalt: PlanInhalt; stelle: Stelle; aendere: Aendere }) {
  const basis = useId();
  const [neu, setNeu] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const { aktiv, bib } = useBibliothek();
  const ausBib = aktiv ? bibVerbindungenFuerPlan(inhalt, bib.verbindungen) : [];
  const optionen = inhalt.verbindungen.map((v) => ({ value: v.id, label: `${v.bezeichnung} · ${ART_NAME[v.art]}` }));

  return (
    <fieldset className="kp-abschnitt">
      <legend>Verbindung</legend>
      {stelle.eltern !== null ? (
        <>
          <label className="kp-feldname" htmlFor={`${basis}-weg`}>Zur Elternstelle</label>
          <div className="kp-zeile">
            {/* popupMatchSelectWidth={false}: die Liste so breit wie die längste Option — im halben Rasterfeld des Flyins
                kürzte sie sonst genau die Art (TMO/DMO), die gleichnamige Verbindungen unterscheidet (Review Phase 4). */}
            <Select id={`${basis}-weg`} value={stelle.verbindungId ?? KEINE} popupMatchSelectWidth={false}
              onChange={(v: string) => {
                const b = v.startsWith(BIB_OPTION) ? bib.verbindungen.find((x) => `${BIB_OPTION}${x.id}` === v) : undefined;
                if (b) { setFehler(aendere((p) => verbindeMitBibVerbindung(p, stelle.id, b, neueId(p, "v")))); return; }
                setFehler(aendere((p) => aendereStelle(p, stelle.id, { verbindungId: v === KEINE ? null : v })));
              }}
              options={[{ value: KEINE, label: "keine (dünne Linie)" }, ...optionen,
                ...(ausBib.length > 0 ? [{ label: "Aus der Bibliothek", options: ausBib.map((b) => ({ value: `${BIB_OPTION}${b.id}`, label: `${b.bezeichnung} · ${ART_NAME[b.art]}` })) }] : [])]} />
            <Button onClick={() => setNeu(true)} disabled={neu}>Neue Verbindung</Button>
          </div>
          {neu ? (
            <NeueVerbindung inhalt={inhalt} verbinde={(op) => {
              const f = aendere((p) => { const r = op(p); return aendereStelle(r.inhalt, stelle.id, { verbindungId: r.verbindungId }); });
              setFehler(f);
              if (f === null) setNeu(false);
            }} />
          ) : null}
        </>
      ) : <p className="kp-hilfe">Eine Stelle der obersten Ebene hat keine Elternstelle.</p>}
      <label className="kp-feldname" htmlFor={`${basis}-kanaele`}>Kanäle an dieser Stelle (ohne Gegenstelle)</label>
      <Select id={`${basis}-kanaele`} mode="multiple" popupMatchSelectWidth={false} value={stelle.kanaele} maxCount={GRENZE.kanaele} placeholder="keine"
        onChange={(k: string[]) => setFehler(aendere((p) => aendereStelle(p, stelle.id, { kanaele: k })))} options={optionen} />
      {fehler ? <p className="kp-feldfehler" role="status">{fehler}</p> : null}
    </fieldset>
  );
}
