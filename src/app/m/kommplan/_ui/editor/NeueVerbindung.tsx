"use client";

import { useState } from "react";
import { Button, Input, Select } from "antd";
import { ART_NAME, LAENGE, VERBINDUNGS_ARTEN, type PlanInhalt, type VerbindungsArt } from "../../_lib/plan/schema";
import { findeVerbindung, legeVerbindungAn } from "../../_lib/plan/verbindungen";
import { neueId } from "./ids";

/**
 * Verbindung eintippen und gleich benutzen. `verbinde` bekommt den Plan, in dem es die Verbindung gibt, und ihre Kennung:
 * gleichnamig vorhanden (gleiche Art) → die vorhandene wird genommen, keine Doppelung.
 */
export function NeueVerbindung({ inhalt, gesperrt = false, verbinde }: {
  inhalt: PlanInhalt; gesperrt?: boolean; verbinde: (op: (p: PlanInhalt) => { inhalt: PlanInhalt; verbindungId: string }) => void;
}) {
  const [bezeichnung, setBezeichnung] = useState("");
  // Vorbelegt mit der Art der zuletzt angelegten Verbindung: in einem Plan sind es meist dieselben (Kritik).
  const [art, setArt] = useState<VerbindungsArt>(() => inhalt.verbindungen.at(-1)?.art ?? "tmo");
  const aus = gesperrt || bezeichnung.trim() === "";
  const sende = () => {
    const id = neueId(inhalt, "v");
    verbinde((p) => {
      const vorhanden = findeVerbindung(p, bezeichnung, art);
      return { inhalt: vorhanden ? p : legeVerbindungAn(p, { id, art, bezeichnung }), verbindungId: vorhanden?.id ?? id };
    });
  };
  return (
    <div className="kp-zeile">
      {/* autoFocus + Enter: „neu eintippen" (§6.4) ist ein Feld, keine Klickstrecke (Kritik) */}
      <Input autoFocus aria-label="Bezeichnung der neuen Verbindung" value={bezeichnung} maxLength={LAENGE.bezeichnung} onChange={(e) => setBezeichnung(e.target.value)} placeholder="z. B. R_UE_2"
        onPressEnter={(e) => { e.preventDefault(); if (!aus) sende(); }} />
      <Select aria-label="Art der neuen Verbindung" value={art} onChange={(a: VerbindungsArt) => setArt(a)} options={VERBINDUNGS_ARTEN.map((a) => ({ value: a, label: ART_NAME[a] }))} />
      <Button type="primary" onClick={sende} disabled={aus}>Anlegen und verbinden</Button>
    </div>
  );
}
