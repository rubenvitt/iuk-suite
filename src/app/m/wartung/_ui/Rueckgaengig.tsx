"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import p from "./pult.module.css";

type Sag = (was: string, zurueck?: () => void) => void;
const Kontext = createContext<Sag>(() => {});

/** So lange steht „Rückgängig“ da. */
const DAUER_MS = 8000;

/**
 * Jede Änderung lässt sich zurücknehmen, statt vorher zu fragen (IDA-520). Der Hinweis hängt am Layout und übersteht so
 * den Wechsel der Seite, etwa nach dem Kopieren eines Wartungsplans.
 */
export function RueckgaengigRahmen({ children }: { children: ReactNode }) {
  const [meld, setMeld] = useState<{ was: string; zurueck?: () => void; nr: number } | null>(null);
  const uhr = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nr = useRef(0);
  const sag = useCallback<Sag>((was, zurueck) => {
    clearTimeout(uhr.current);
    setMeld({ was, zurueck, nr: ++nr.current });
    uhr.current = setTimeout(() => setMeld(null), DAUER_MS);
  }, []);
  useEffect(() => () => clearTimeout(uhr.current), []);
  return (
    <Kontext.Provider value={sag}>
      {children}
      {meld && (
        <div key={meld.nr} className={p.meld} role="status" data-rolle="rueckgaengig">
          <span>{meld.was}</span>
          {meld.zurueck && <button type="button" onClick={() => { setMeld(null); meld.zurueck?.(); }}>Rückgängig</button>}
        </div>
      )}
    </Kontext.Provider>
  );
}

export const useRueckgaengig = (): Sag => useContext(Kontext);
