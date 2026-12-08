"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * AUTOSPEICHERN MIT RUHEZEIT. Jede Änderung startet die Uhr neu; nach `ruheMs` ohne Änderung geht der
 * letzte Stand an `speichere`. Was nicht ankommt, bleibt im Zustand der Seite stehen — der Speicherer hält
 * nie eine eigene Kopie, die verloren gehen könnte — und der nächste Tastendruck oder „Erneut versuchen“
 * schickt ihn noch einmal.
 *
 * - `vorbereite` macht aus dem Stand der Seite, was hinausgeht (`daten`), oder sagt, warum gerade nichts geht
 *   (`grund`, Status „wartet“). Verglichen wird auf `daten`: ändert sich nur, was `vorbereite` zurückhält
 *   (etwa eine leere Option einer offenen Umfrage), bleibt der Status „gespeichert“.
 * - Immer nur EIN Aufruf zugleich: kommt eine Änderung während des Speicherns, wartet der nächste Lauf auf den
 *   laufenden und schickt dann den dann aktuellen Stand.
 * - Solange etwas ungespeichert ist, fragt der Browser beim Verlassen der Seite nach; wer sie innerhalb des
 *   Moduls verlässt, dessen Stand geht beim Abbau noch hinaus (den Rest sichert der Baukasten in der Sitzung).
 */
export type Speicherstand =
  | { status: "gespeichert"; um: number | null }
  | { status: "ungespeichert" }
  | { status: "speichert" }
  | { status: "wartet"; grund: string }
  | { status: "fehler"; meldung: string };

type Ergebnis = { ok: true } | { ok: false; fehler: string };
export type Vorbereitet<P> = { daten: P } | { grund: string };

const KEINE_VERBINDUNG = "Die Änderungen sind nicht angekommen. Prüf deine Verbindung.";

/**
 * Signatur der vorbereiteten Daten. Ein Stand mit Wartegrund hat keine: `WARTET` gleicht keiner JSON-Signatur
 * und, weil `gespeichert` nie `WARTET` wird (Anfang ohne Daten: `NIE`), auch nie dem gespeicherten Stand.
 */
const WARTET = Symbol("wartet");
const NIE = Symbol("nie gespeichert");
type Signatur = string | typeof WARTET | typeof NIE;

function signatur<P>(v: Vorbereitet<P>): string | typeof WARTET {
  return "daten" in v ? JSON.stringify(v.daten) : WARTET;
}

export function useAutospeichern<T, P>({
  wert,
  vorbereite,
  speichere,
  ruheMs,
  auchUngespeichert = false,
}: {
  wert: T;
  vorbereite: (wert: T) => Vorbereitet<P>;
  speichere: (daten: P) => Promise<Ergebnis>;
  ruheMs: number;
  /** Steht noch etwas nur hier, das `vorbereite` bewusst zurückhält: dann fragt der Browser beim Verlassen trotzdem nach. */
  auchUngespeichert?: boolean;
}) {
  const [anfang] = useState<Signatur>(() => {
    const s = signatur(vorbereite(wert));
    return s === WARTET ? NIE : s;
  });
  const [stand, setStand] = useState<Speicherstand>({ status: "gespeichert", um: null });

  const wertRef = useRef(wert);
  const vorbereiteRef = useRef(vorbereite);
  const speichereRef = useRef(speichere);
  useEffect(() => {
    wertRef.current = wert;
    vorbereiteRef.current = vorbereite;
    speichereRef.current = speichere;
  });
  /** Signatur der zuletzt angekommenen Daten. */
  const gespeichert = useRef(anfang);
  const uhr = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lauf = useRef<Promise<boolean> | null>(null);
  const zuletztUm = useRef<number | null>(null);

  const anhalten = () => {
    if (uhr.current !== null) clearTimeout(uhr.current);
    uhr.current = null;
  };

  /** Speichert den aktuellen Stand sofort; `true`, wenn er danach auf dem Server steht. */
  const jetzt = useCallback(async (): Promise<boolean> => {
    anhalten();
    while (lauf.current) await lauf.current;
    const v = vorbereiteRef.current(wertRef.current);
    if (!("daten" in v)) {
      setStand({ status: "wartet", grund: v.grund });
      return false;
    }
    const sig = JSON.stringify(v.daten);
    if (sig === gespeichert.current) {
      setStand({ status: "gespeichert", um: zuletztUm.current });
      return true;
    }
    setStand({ status: "speichert" });
    const dieser = (async () => {
      try {
        const r = await speichereRef.current(v.daten);
        if (!r.ok) {
          setStand({ status: "fehler", meldung: r.fehler });
          return false;
        }
        gespeichert.current = sig;
        zuletztUm.current = Date.now();
        return true;
      } catch {
        setStand({ status: "fehler", meldung: KEINE_VERBINDUNG });
        return false;
      }
    })();
    lauf.current = dieser;
    const ok = await dieser;
    lauf.current = null;
    if (ok) {
      // Kam während des Speicherns eine Änderung, läuft ihre Uhr schon (Effekt unten).
      const nachher = signatur(vorbereiteRef.current(wertRef.current));
      setStand(nachher === sig ? { status: "gespeichert", um: zuletztUm.current } : { status: "ungespeichert" });
    }
    return ok;
  }, []);

  // Der Schlüssel hat zwei Teile: den Wert UND was `vorbereite` daraus macht. Ändert sich nur Letzteres — der
  // Statuswechsel einer Umfrage per Router-Refresh, die neue Basis —, bliebe der Wert gleich und der Effekt stünde still.
  const vorbereitet = signatur(vorbereite(wert));
  const schluessel = `${JSON.stringify(wert)}|${typeof vorbereitet === "string" ? vorbereitet : "wartet"}`;
  useEffect(() => {
    anhalten();
    if (signatur(vorbereiteRef.current(wertRef.current)) === gespeichert.current) {
      if (!lauf.current) setStand((s) => (s.status === "gespeichert" ? s : { status: "gespeichert", um: zuletztUm.current }));
      return;
    }
    setStand((s) => (s.status === "speichert" ? s : { status: "ungespeichert" }));
    uhr.current = setTimeout(() => void jetzt(), ruheMs);
    return anhalten;
  }, [schluessel, ruheMs, jetzt]);

  // Wer die Seite innerhalb der Ruhezeit im Modul verlässt (Zurück, Menü), dessen letzter Stand geht trotzdem hinaus.
  useEffect(() => () => {
    if (signatur(vorbereiteRef.current(wertRef.current)) !== gespeichert.current) void jetzt();
  }, [jetzt]);

  const offen = stand.status !== "gespeichert" || auchUngespeichert;
  useEffect(() => {
    if (!offen) return;
    const warnen = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Ältere Browser fragen nur mit gesetztem `returnValue` nach.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warnen);
    return () => window.removeEventListener("beforeunload", warnen);
  }, [offen]);

  return { stand, jetzt };
}
