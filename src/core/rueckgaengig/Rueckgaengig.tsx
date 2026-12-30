"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import s from "./rueckgaengig.module.css";

/** So lange steht „Rückgängig“ da. */
export const DAUER_MS = 8000;
/** Mehr Meldungen stehen nie zugleich; die älteste weicht. */
const HOECHSTENS = 3;

export interface MeldeOptionen {
  /**
   * Eine neue Meldung ersetzt die mit demselben Schlüssel, andere bleiben daneben stehen. Ohne Schlüssel gibt es genau
   * eine: richtig, wo „Rückgängig“ den ganzen vorigen Stand zurückschreibt und ein älteres den neueren Schritt mitnähme.
   */
  schluessel?: string;
  /** Der Fokus geht auf „Rückgängig“, wenn das Element der Aktion verschwunden ist, sonst fiele er auf `body`. */
  fokus?: boolean;
}

export interface Rueckgaengig {
  /** `zurueck` läuft höchstens einmal, die Meldung ist dann schon weg; einen Fehler meldet der Aufrufer. */
  melde: (was: string, zurueck?: () => void, optionen?: MeldeOptionen) => void;
  /** Nimmt eine Meldung weg, deren „Rückgängig“ nicht mehr stimmt. */
  schliesse: (schluessel: string) => void;
}

interface Eintrag { nr: number; schluessel: string; was: string; zurueck?: () => void; fokus: boolean }

const ohneRahmen = () => { throw new Error("useRueckgaengig braucht den RueckgaengigRahmen (src/app/layout.tsx)."); };
const Kontext = createContext<Rueckgaengig>({ melde: ohneRahmen, schliesse: ohneRahmen });

/**
 * DIE Meldung mit „Rückgängig“ der Suite (`docs/design/README.md`, Formulare, Regel 4; IDA-521). Sie hängt am
 * Wurzel-Layout und übersteht so den Wechsel der Seite, etwa nach dem Löschen einer Wiki-Seite.
 */
export function RueckgaengigRahmen({ children }: { children: ReactNode }) {
  const [liste, setListe] = useState<Eintrag[]>([]);
  const nr = useRef(0);
  const entferne = useCallback((weg: number) => setListe((alt) => alt.filter((e) => e.nr !== weg)), []);
  const api = useMemo<Rueckgaengig>(() => ({
    melde: (was, zurueck, { schluessel = "", fokus = false } = {}) => {
      const neu = { nr: ++nr.current, schluessel, was, zurueck, fokus };
      setListe((alt) => [...alt.filter((e) => e.schluessel !== schluessel), neu].slice(-HOECHSTENS));
    },
    schliesse: (schluessel) => setListe((alt) => (alt.some((e) => e.schluessel === schluessel) ? alt.filter((e) => e.schluessel !== schluessel) : alt)),
  }), []);
  return (
    <Kontext.Provider value={api}>
      {children}
      {liste.length > 0 && (
        <div className={s.stapel}>
          {liste.map((e) => <Meldung key={e.nr} eintrag={e} entferne={entferne} />)}
        </div>
      )}
    </Kontext.Provider>
  );
}

/** Unter dem Mauszeiger und bei sichtbarem Tastaturfokus läuft die Zeit nicht ab. */
function Meldung({ eintrag, entferne }: { eintrag: Eintrag; entferne: (nr: number) => void }) {
  const { nr, was, zurueck, fokus } = eintrag;
  const knopf = useRef<HTMLButtonElement>(null);
  const [zeiger, setZeiger] = useState(false);
  const [tastatur, setTastatur] = useState(false);
  const haelt = zeiger || tastatur;
  useEffect(() => { if (fokus) knopf.current?.focus(); }, [fokus]);
  useEffect(() => {
    if (haelt) return;
    const uhr = setTimeout(() => entferne(nr), DAUER_MS);
    return () => clearTimeout(uhr);
  }, [haelt, nr, entferne]);
  return (
    <div
      className={s.meldung} role="status" data-rolle="rueckgaengig"
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setZeiger(true); }} onPointerLeave={() => setZeiger(false)}
      onFocus={(e) => setTastatur(e.target.matches(":focus-visible"))} onBlur={() => setTastatur(false)}
    >
      <span>{was}</span>
      {zurueck && <button ref={knopf} type="button" onClick={() => { entferne(nr); zurueck(); }}>Rückgängig</button>}
    </div>
  );
}

export const useRueckgaengig = (): Rueckgaengig => useContext(Kontext);
