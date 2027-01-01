"use client";

import { useState, type ReactNode } from "react";
import { Button, DatePicker } from "antd";
import dayjs from "dayjs";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { trifft } from "../_lib/suche";
import { Blatt } from "./fachblatt/Blatt";
import modul from "./verwaltung.module.css";
import s from "./fachblatt/fachblatt.module.css";
import { Gruppe, Nichts, Zeile } from "./fachblatt/Liste";
import { Ikone } from "./ikonen";
import { Pillen, type FeldMarke, type Pille } from "./Pillen";
import { Suchfeld } from "./Suchfeld";

export type AktiverFilter = { text: string; weg: () => void };

/** IDA-538: ein Knopf öffnet alle Filter; was gerade gilt, steht daneben und geht mit einem Tipp weg. */
export function Filter({ aktiv, children }: { aktiv: readonly AktiverFilter[]; children: ReactNode }) {
  const [offen, setOffen] = useState(false);
  return (
    <>
      <Button icon={<Ikone name="liste" groesse={16} />} onClick={() => setOffen(true)}>Filter</Button>
      {aktiv.map((f) => (
        <Button key={f.text} onClick={f.weg} aria-label={`Filter ${f.text} entfernen`} icon={<Ikone name="kreuz" groesse={14} />} iconPlacement="end">{f.text}</Button>
      ))}
      {offen ? (
        <Blatt titel="Filter" onZu={() => setOffen(false)}>
          {children}
          <div className={s.fuss}><Button type="primary" onClick={() => setOffen(false)}>Fertig</Button></div>
        </Blatt>
      ) : null}
    </>
  );
}

export function FilterFeld({ titel, children }: { titel: string; children: ReactNode }) {
  return <section aria-label={titel} className={s.wahlen}><h3>{titel}</h3>{children}</section>;
}

/** Eine Wahl, deren erste Pille den Filter aufhebt. */
export function FilterPillen({ titel, alle, wert, werte, onWert }: {
  titel: string; alle: string; wert: string; werte: readonly Pille[]; onWert: (wert: string) => void;
}) {
  return (
    <FilterFeld titel={titel}>
      <Pillen name={titel} wert={wert} werte={[{ wert: "", text: alle }, ...werte]} onWert={onWert} />
    </FilterFeld>
  );
}

const tag = (wert: string) => (wert ? dayjs(wert) : null);
export const tagText = (wert: string) => dayjs(wert).format("DD.MM.YYYY");

/** Von und bis als „YYYY-MM-DD“, leer = offen. */
export function Zeitraum({ von, bis, onWert }: { von: string; bis: string; onWert: (teil: { von?: string; bis?: string }) => void }) {
  return (
    <FilterFeld titel="Zeitraum">
      <div className={s.feldpaar}>
        <DatePicker
          popupAlign={WAEHLER_IM_BILD} value={tag(von)} format="DD.MM.YYYY" aria-label="Zeitraum von" placeholder="von"
          disabledDate={(d) => (bis ? d.isAfter(dayjs(bis), "day") : false)} onChange={(d) => onWert({ von: d ? d.format("YYYY-MM-DD") : "" })}
        />
        <DatePicker
          popupAlign={WAEHLER_IM_BILD} value={tag(bis)} format="DD.MM.YYYY" aria-label="Zeitraum bis" placeholder="bis"
          disabledDate={(d) => (von ? d.isBefore(dayjs(von), "day") : false)} onChange={(d) => onWert({ bis: d ? d.format("YYYY-MM-DD") : "" })}
        />
      </div>
    </FilterFeld>
  );
}

export const zeitraumAktiv = (von: string, bis: string, onWert: (teil: { von?: string; bis?: string }) => void): AktiverFilter[] => [
  ...(von ? [{ text: `ab ${tagText(von)}`, weg: () => onWert({ von: "" }) }] : []),
  ...(bis ? [{ text: `bis ${tagText(bis)}`, weg: () => onWert({ bis: "" }) }] : []),
];

/** So viele Zeilen stehen ohne Suche da; passt alles hinein, braucht es kein Suchfeld. */
const WAHL_ZEILEN = 8;

/** Einen aus vielen wählen: tippen, antippen. In einem `Form.Item` kommen `value` und `onChange` von dort. */
export function SuchWahlFeld({ name, werte, value, onChange, ...marke }: {
  name: string; werte: readonly Pille[]; value?: string | null; onChange?: (wert: string | undefined) => void;
} & FeldMarke) {
  const [suche, setSuche] = useState("");
  const gewaehlt = werte.find((w) => w.wert === value);
  const treffer = gewaehlt && suche === "" ? [] : werte.filter((w) => w !== gewaehlt && trifft(w.text, suche)).slice(0, WAHL_ZEILEN);
  return (
    <div className={`${modul.modul} ${s.wahlen}`} role="group" aria-label={name} aria-describedby={marke["aria-describedby"]} data-ungueltig={marke["aria-invalid"] ? true : undefined}>
      {werte.length > WAHL_ZEILEN ? <Suchfeld wert={suche} onWert={setSuche} platzhalter={`${name} suchen`} breite={9999} /> : null}
      {gewaehlt || treffer.length > 0 ? (
        <Gruppe>
          {gewaehlt ? <Zeile name={gewaehlt.text} an onAn={() => onChange?.(undefined)} /> : null}
          {treffer.map((w) => <Zeile key={w.wert} name={w.text} an={false} onAn={() => { onChange?.(w.wert); setSuche(""); }} />)}
        </Gruppe>
      ) : <Nichts>{werte.length === 0 ? "Nichts zur Wahl" : "Kein Treffer"}</Nichts>}
    </div>
  );
}

export function SuchWahl({ titel, wert, werte, onWert }: {
  titel: string; wert: string; werte: readonly Pille[]; onWert: (wert: string) => void;
}) {
  return (
    <FilterFeld titel={titel}>
      <SuchWahlFeld name={titel} werte={werte} value={wert} onChange={(neu) => onWert(neu ?? "")} />
    </FilterFeld>
  );
}
