"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Ergebnis } from "../_lib/typen";

export type SpeicherZustand = "ok" | "offen" | "fehler";

/**
 * SPEICHERN BEIM TUN (IDA-520): der Wartungsplan hat keinen Speichern-Knopf. Es läuft immer nur ein Aufruf, danach geht
 * der jeweils neueste Stand hinaus; beim Verlassen der Seite sofort. Kam ein Aufruf nicht durch, bleibt der Stand liegen
 * (`fehler`), bis er noch einmal gesendet wird; lehnt der Server ab, entscheidet der Aufrufer.
 */
export function useSpeicher<T>(opt: {
  sende: (w: T) => Promise<Ergebnis>;
  gespeichert?: (w: T, r: Extract<Ergebnis, { ok: true }>) => void;
  abgelehnt: (fehler: string) => void;
}) {
  const [zustand, setZustand] = useState<SpeicherZustand>("ok");
  const optRef = useRef(opt);
  useLayoutEffect(() => { optRef.current = opt; });
  const wartet = useRef<{ w: T } | null>(null);
  const laeuft = useRef(false);
  const uhr = useRef<ReturnType<typeof setTimeout>>(undefined);

  const los = useCallback(async () => {
    clearTimeout(uhr.current);
    if (laeuft.current) return;
    laeuft.current = true;
    while (wartet.current) {
      const { w } = wartet.current;
      wartet.current = null;
      try {
        const r = await optRef.current.sende(w);
        if (r.ok) optRef.current.gespeichert?.(w, r);
        else {
          wartet.current = null;
          optRef.current.abgelehnt(r.fehler);
        }
      } catch {
        wartet.current ??= { w };
        laeuft.current = false;
        setZustand("fehler");
        return;
      }
    }
    laeuft.current = false;
    setZustand("ok");
  }, []);

  const plane = useCallback((w: T, ms = 0) => {
    wartet.current = { w };
    setZustand("offen");
    clearTimeout(uhr.current);
    uhr.current = setTimeout(() => void los(), ms);
  }, [los]);

  useEffect(() => {
    const vorher = (e: BeforeUnloadEvent) => { if (wartet.current || laeuft.current) e.preventDefault(); };
    window.addEventListener("beforeunload", vorher);
    return () => {
      window.removeEventListener("beforeunload", vorher);
      void los();
    };
  }, [los]);

  return { zustand, plane, nochmal: los };
}
