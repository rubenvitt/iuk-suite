"use client";

import { useState } from "react";
import { Input } from "antd";
import { cmAlsMeter, meterAlsCm } from "../../_lib/akte/anzeige";
import s from "./halle.module.css";

/** Ein Maß in Metern mit Komma. Was noch keine Zahl im Rahmen ist, bleibt stehen, bis das Feld den Fokus verliert. */
export function MassFeld({ id, wort, wert, min, max, leer = false, setze }: { id: string; wort: string; wert: number | null; min: number; max: number; leer?: boolean; setze: (cm: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const cm = text === null ? wert : meterAlsCm(text);
  const gueltig = cm === null ? leer : cm !== "ungueltig" && cm >= min && cm <= max;
  return (
    <div className={s.feld}>
      <label htmlFor={id}>{wort}</label>
      <Input
        id={id} inputMode="decimal" suffix="m" value={text ?? cmAlsMeter(wert)} status={gueltig ? undefined : "error"}
        onChange={(e) => {
          setText(e.target.value);
          const neu = meterAlsCm(e.target.value);
          if (neu === null ? leer : neu !== "ungueltig" && neu >= min && neu <= max) setze(neu as number | null);
        }}
        onBlur={() => setText(null)}
      />
    </div>
  );
}
