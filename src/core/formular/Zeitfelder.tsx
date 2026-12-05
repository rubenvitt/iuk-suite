"use client";

import { useSyncExternalStore } from "react";
import { DatePicker, TimePicker, type TimePickerProps } from "antd";
import deDE from "antd/es/date-picker/locale/de_DE";
import type { Dayjs } from "dayjs";
import "dayjs/locale/de";
import { enterUebernimmtNurDasFeld } from "@/core/formular/enter";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { alsDayjs, ausDayjs } from "./datum";
import s from "./zeitfelder.module.css";

export interface Zeitraum { von: number | null; bis: number | null }

/** Auf dem Telefon kein Tippen ins Feld: die Bildschirmtastatur verdeckt sonst das Auswahlfenster. */
const GROB = "(pointer: coarse)";
function abonniere(melden: () => void): () => void {
  const abfrage = window.matchMedia(GROB);
  abfrage.addEventListener("change", melden);
  return () => abfrage.removeEventListener("change", melden);
}
function useBeruehrung(): boolean {
  return useSyncExternalStore(abonniere, () => window.matchMedia(GROB).matches, () => false);
}

/** Vorgabe für `raster`: Minutenschritt der Uhrzeit, wie in der Schichtplanung. */
const ZEITFELD_RASTER_MIN = 5;

/** Minutenschritt, wie antds Zeitfeld ihn annimmt (ein Teiler von 60). */
type Raster = NonNullable<TimePickerProps["minuteStep"]>;

/** Tag aus dem Datumsfeld, Uhrzeit aus dem Zeitfeld — als Wanduhr in der Suite-Zone, gerastet. */
function verbinde(tag: Dayjs, uhr: Dayjs, raster: Raster): number {
  const schritt = raster * 60_000;
  return Math.round(ausDayjs(tag.hour(uhr.hour()).minute(uhr.minute()).second(0).millisecond(0)) / schritt) * schritt;
}

/**
 * Beginn und Ende als je ein Datums- und ein Uhrzeitfeld statt eines Bereichswählers mit
 * Zeitspalten: der passt auf dem Telefon nicht in die Breite (Ruben, 01.11.2026). Wer den Beginn
 * verschiebt, verschiebt das Ende mit, die Dauer bleibt. Werte sind Millisekunden in der Suite-Zone
 * (`core/zeit`), nicht in der Zone des Browsers. Herkunft: Schichtplanung; seit IDA-418 in `core`,
 * weil `veranstaltungen` dieselben Felder braucht.
 */
export function Zeitfelder({ wert, onChange, ohneLeeren, fehlerId, pflicht, raster = ZEITFELD_RASTER_MIN }: {
  /** `fehlerId`: Kennung der Fehlermeldung zum Zeitraum; gesetzt, gelten die Eingaben als ungültig. */
  wert: Zeitraum; onChange: (w: Zeitraum) => void; ohneLeeren?: boolean; fehlerId?: string; pflicht?: boolean;
  /** Minutenschritt der Uhrzeit; jede Eingabe wird darauf gerundet. */
  raster?: Raster;
}) {
  const beruehrung = useBeruehrung();
  const von = wert.von === null ? null : alsDayjs(wert.von);
  const bis = wert.bis === null ? null : alsDayjs(wert.bis);

  const setzeBeginn = (tag: Dayjs | null, uhr: Dayjs | null) => {
    if (!tag) { if (!ohneLeeren) onChange({ von: null, bis: wert.bis }); return; }
    const neu = verbinde(tag, uhr ?? tag.hour(8).minute(0), raster);
    const dauer = wert.von !== null && wert.bis !== null ? wert.bis - wert.von : null;
    onChange({ von: neu, bis: dauer !== null ? neu + dauer : wert.bis });
  };
  const setzeEnde = (tag: Dayjs | null, uhr: Dayjs | null) => {
    if (!tag) { if (!ohneLeeren) onChange({ von: wert.von, bis: null }); return; }
    onChange({ von: wert.von, bis: verbinde(tag, uhr ?? von ?? tag.hour(8).minute(0), raster) });
  };

  const gemeinsam = {
    popupAlign: WAEHLER_IM_BILD,
    locale: deDE,
    inputReadOnly: beruehrung,
    allowClear: !ohneLeeren,
    onKeyDown: enterUebernimmtNurDasFeld,
    style: { width: "100%" },
    ...(fehlerId ? { status: "error" as const, "aria-invalid": true, "aria-describedby": fehlerId } : {}),
  };
  const uhrzeit = { format: "HH:mm", minuteStep: raster, needConfirm: false, showNow: false, allowClear: false } as const;

  return (
    <div className={s.zeitfelder}>
      <span className={s.titel}>Beginn</span>
      <DatePicker {...gemeinsam} popupAlign={WAEHLER_IM_BILD} aria-label="Beginn Datum" aria-required={pflicht || undefined} placeholder="Datum" format={["DD.MM.YYYY", "D.M.YYYY"]}
        value={von} onChange={(t: Dayjs | null) => setzeBeginn(t, von)} />
      <TimePicker {...gemeinsam} {...uhrzeit} popupAlign={WAEHLER_IM_BILD} aria-label="Beginn Uhrzeit" placeholder="Uhrzeit"
        value={von} disabled={!von} onChange={(u: Dayjs | null) => { if (von && u) setzeBeginn(von, u); }} />
      <span className={s.titel}>Ende</span>
      <DatePicker {...gemeinsam} popupAlign={WAEHLER_IM_BILD} aria-label="Ende Datum" aria-required={pflicht || undefined} placeholder="Datum" format={["DD.MM.YYYY", "D.M.YYYY"]}
        value={bis} onChange={(t: Dayjs | null) => setzeEnde(t, bis)} />
      <TimePicker {...gemeinsam} {...uhrzeit} popupAlign={WAEHLER_IM_BILD} aria-label="Ende Uhrzeit" placeholder="Uhrzeit"
        value={bis} disabled={!bis} onChange={(u: Dayjs | null) => { if (bis && u) setzeEnde(bis, u); }} />
    </div>
  );
}
