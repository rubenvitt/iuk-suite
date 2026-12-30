"use client";

import { useState } from "react";
import { Input } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { NAME_MAX } from "../_lib/eingabe";
import { passt, wahlZuName, type FahrzeugWahl } from "../_lib/fahrzeugsuche";
import type { BekannteOrte } from "../_lib/typen";
import { VORLAGEN } from "../_lib/vorlagen";
import { ArtZeichen } from "./teile";
import p from "./pult.module.css";

/** Auswahl in Dialogen ohne Aufklapplisten (IDA-520): Wartungsplan als Kacheln, Ort und Gruppe als Chips. */
export interface ArtAuswahl { id: string; name: string; einzahl: string; ikone: string }

function Raster({ l, wert, onChange, name }: { l: readonly { id: string; name: string; ikone: string }[]; wert: string | null; onChange: (id: string) => void; name: string }) {
  return (
    <div className={p.wahlraster} role="radiogroup" aria-label={name}>
      {l.map((x) => <button key={x.id} type="button" role="radio" aria-checked={wert === x.id} onClick={() => onChange(x.id)}><ArtZeichen ikone={x.ikone} groesse={26} /><span>{x.name}</span></button>)}
    </div>
  );
}

export function PlanWahl({ arten, wert, onChange }: { arten: readonly ArtAuswahl[]; wert: string | null; onChange: (id: string) => void }) {
  return <Raster l={arten} wert={wert} onChange={onChange} name="Wartungsplan" />;
}

/** Vorlagen, die es noch nicht als Plan gibt; eine gewählte wird beim Anlegen zum eigenen Plan. */
export function VorlagenWahl({ arten, wert, onChange }: { arten: readonly ArtAuswahl[]; wert: string | null; onChange: (id: string) => void }) {
  const da = new Set(arten.map((a) => a.name));
  return <Raster l={VORLAGEN.filter((v) => !da.has(v.name))} wert={wert} onChange={onChange} name="Vorlage" />;
}

export function Chipwahl({ optionen, wert, onChange, name, disabled }: { optionen: readonly { id: string; name: string }[]; wert: string | null; onChange: (id: string) => void; name: string; disabled?: boolean }) {
  return (
    <div className={p.chips} role="radiogroup" aria-label={name}>
      {optionen.map((o) => <button key={o.id} type="button" role="radio" disabled={disabled} aria-checked={wert === o.id} onClick={() => onChange(o.id)}>{o.name}</button>)}
    </div>
  );
}

export interface OrtWert { ortArt: "lager" | "fahrzeug"; ort: string; fahrzeugId: string | null }

/** Ab so vielen Orten hilft ein Suchfeld. */
const SUCHE_AB = 12;

/**
 * Wo steht es? Die Fahrzeuge der Fahrzeugverwaltung (IDA-342, mit Kennung) und jeder Ort, der schon vorkommt; „Woanders“
 * nimmt einen neuen auf. Ein getippter Fahrzeugname, den die Fahrzeugverwaltung kennt, wird verknüpft.
 */
export function OrtWahl({ wert, onChange, orte, fahrzeuge }: { wert: OrtWert; onChange: (w: OrtWert) => void; orte: BekannteOrte; fahrzeuge: readonly FahrzeugWahl[] }) {
  const namen = new Set(fahrzeuge.map((f) => f.name));
  const alle = [
    ...fahrzeuge.map((f) => ({ key: `f:${f.id}`, zusatz: f.kennzeichen, suche: f, w: { ortArt: "fahrzeug", ort: f.name, fahrzeugId: f.id } as OrtWert })),
    ...orte.fahrzeug.filter((o) => !namen.has(o)).map((o) => ({ key: `v:${o}`, zusatz: null, suche: null, w: { ortArt: "fahrzeug", ort: o, fahrzeugId: null } as OrtWert })),
    ...orte.lager.map((o) => ({ key: `l:${o}`, zusatz: null, suche: null, w: { ortArt: "lager", ort: o, fahrzeugId: null } as OrtWert })),
  ];
  const doppelt = (n: string) => fahrzeuge.filter((f) => f.name === n).length > 1;
  const gleich = (w: OrtWert) => w.ortArt === wert.ortArt && w.ort === wert.ort && (w.fahrzeugId === wert.fahrzeugId || !w.fahrzeugId);
  const [anders, setAnders] = useState(() => alle.length === 0 || (wert.ort !== "" && !alle.some((x) => gleich(x.w))));
  const [suche, setSuche] = useState("");
  const q = suche.trim().toLowerCase();
  const sicht = alle.filter((x) => gleich(x.w) || !q || (x.suche ? passt(x.suche, suche) : x.w.ort.toLowerCase().includes(q)));
  const tippe = (ort: string, ortArt = wert.ortArt) => onChange({ ortArt, ort, fahrzeugId: ortArt === "fahrzeug" ? wahlZuName([...fahrzeuge], ort)?.id ?? null : null });
  return (
    <>
      {alle.length > SUCHE_AB && !anders && <Input allowClear prefix={<Icons8Ikone name="search" groesse={16} />} placeholder="Ort suchen" aria-label="Ort suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />}
      <div className={p.chips} role="radiogroup" aria-label="Wo steht es?">
        {sicht.map((x) => (
          <button key={x.key} type="button" role="radio" aria-checked={!anders && gleich(x.w)} onClick={() => { setAnders(false); onChange(x.w); }}>
            <Icons8Ikone name={x.w.ortArt === "fahrzeug" ? "truck" : "warehouse"} groesse={16} />{x.w.ort}{doppelt(x.w.ort) && x.zusatz ? ` (${x.zusatz})` : ""}
          </button>
        ))}
        {alle.length > 0 && <button type="button" role="radio" aria-checked={anders} onClick={() => { setAnders(true); onChange({ ...wert, ort: "", fahrzeugId: null }); }}>Woanders</button>}
      </div>
      {anders && (
        <>
          <Chipwahl name="Art des Orts" optionen={[{ id: "lager", name: "Lager" }, { id: "fahrzeug", name: "Fahrzeug" }]} wert={wert.ortArt} onChange={(a) => tippe(wert.ort, a as OrtWert["ortArt"])} />
          <Input id="gw-ort" maxLength={NAME_MAX} placeholder={wert.ortArt === "fahrzeug" ? "Name des Fahrzeugs" : "Zum Beispiel Regal 3"} aria-label="Ort" value={wert.ort} onChange={(e) => tippe(e.target.value)} />
        </>
      )}
    </>
  );
}
