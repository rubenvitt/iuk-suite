"use client";

import { useEffect, useRef, useState } from "react";
import { Ikone } from "../ikonen";
import s from "./fachblatt.module.css";

const WARTE_MS = 600;

/**
 * Minus, Zahl, Plus. Gespeichert wird erst, wenn die Finger kurz ruhen: fünfmal Plus ist eine
 * Änderung, nicht fünf. Die Zahl steht sofort da.
 */
export function Zaehler({ wert, name, min = 1, max = 9999, sofort = false, onWert }: {
  wert: number; name: string; min?: number; max?: number;
  /** Für ein Formular mit eigenem Knopf: die Zahl gilt gleich, nicht erst nach der Ruhezeit. */
  sofort?: boolean; onWert: (n: number) => void;
}) {
  const [entwurf, setEntwurf] = useState<string | null>(null);
  const [gesehen, setGesehen] = useState(wert);
  const uhr = useRef<ReturnType<typeof setTimeout> | null>(null);
  const melde = useRef(onWert);
  const offen = useRef<number | null>(null);
  useEffect(() => { melde.current = onWert; });
  // Der neue Stand vom Server löst den Entwurf ab.
  if (gesehen !== wert) {
    setGesehen(wert);
    setEntwurf(null);
  }

  const sende = () => {
    if (uhr.current) clearTimeout(uhr.current);
    uhr.current = null;
    const n = offen.current;
    offen.current = null;
    if (n !== null) melde.current(n);
  };
  // Wer die Seite wechselt, bevor die Zeit um ist, verliert nichts.
  useEffect(() => () => {
    if (uhr.current) clearTimeout(uhr.current);
    if (offen.current !== null) melde.current(offen.current);
  }, []);

  const zahl = entwurf === null ? wert : Number(entwurf) || 0;
  const setze = (n: number) => {
    const neu = Math.min(max, Math.max(min, n));
    setEntwurf(String(neu));
    offen.current = neu === wert ? null : neu;
    if (uhr.current) clearTimeout(uhr.current);
    if (sofort) sende();
    else uhr.current = setTimeout(sende, WARTE_MS);
  };
  const fertig = () => {
    if (entwurf === null) return;
    const n = entwurf === "" ? wert : Math.min(max, Math.max(min, Number(entwurf)));
    setEntwurf(n === wert ? null : String(n));
    offen.current = n === wert ? null : n;
    sende();
  };
  return (
    <span className={s.zaehler} role="group" aria-label={name}>
      <button type="button" aria-label={`${name} weniger`} disabled={zahl <= min} onClick={() => setze(zahl - 1)}><Ikone name="minus" groesse={16} /></button>
      <input
        aria-label={name} inputMode="numeric" value={entwurf ?? String(wert)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setEntwurf(e.target.value.replace(/\D/g, "").slice(0, 4))}
        onBlur={fertig}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); fertig(); } }}
      />
      <button type="button" aria-label={`${name} mehr`} disabled={zahl >= max} onClick={() => setze(zahl + 1)}><Ikone name="plus" groesse={16} /></button>
    </span>
  );
}
