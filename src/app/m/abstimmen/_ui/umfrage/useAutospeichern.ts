"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * AUTOSPEICHERN MIT RUHEZEIT. Jede Änderung startet die Uhr neu; nach `ruheMs` ohne Änderung geht der
 * letzte Stand an `speichere`. Was nicht ankommt, bleibt im Zustand der Seite stehen — der Speicherer hält
 * nie eine eigene Kopie, die verloren gehen könnte — und der nächste Tastendruck oder „Erneut versuchen“
 * schickt ihn noch einmal.
 *
 * - Immer nur EIN Aufruf zugleich: kommt eine Änderung während des Speicherns, wartet der nächste Lauf auf den
 *   laufenden und schickt dann den dann aktuellen Stand.
 * - `pruefe` hält den Lauf an, solange der Stand so nicht gespeichert werden kann (etwa ein leerer Titel); der
 *   Grund steht dann beim Status („wartet“), nicht als Fehler.
 * - Verglichen wird per JSON: ein Stand, der dem gespeicherten gleicht (Tippen und wieder Löschen), geht nicht
 *   noch einmal hinaus.
 * - Solange etwas ungespeichert ist, fragt der Browser beim Verlassen der Seite nach.
 */
export type Speicherstand =
  | { status: "gespeichert"; um: number | null }
  | { status: "ungespeichert" }
  | { status: "speichert" }
  | { status: "wartet"; grund: string }
  | { status: "fehler"; meldung: string };

type Ergebnis = { ok: true } | { ok: false; fehler: string };

const KEINE_VERBINDUNG = "Die Änderungen sind nicht angekommen. Prüf deine Verbindung.";

export function useAutospeichern<T>({
  wert,
  speichere,
  pruefe,
  ruheMs,
}: {
  wert: T;
  speichere: (wert: T) => Promise<Ergebnis>;
  /** Grund, warum der Stand (noch) nicht gespeichert werden kann; `null` = kann. */
  pruefe: (wert: T) => string | null;
  ruheMs: number;
}) {
  const schluessel = JSON.stringify(wert);
  const [stand, setStand] = useState<Speicherstand>({ status: "gespeichert", um: null });

  const wertRef = useRef(wert);
  const speichereRef = useRef(speichere);
  const pruefeRef = useRef(pruefe);
  useEffect(() => {
    wertRef.current = wert;
    speichereRef.current = speichere;
    pruefeRef.current = pruefe;
  });
  const gespeichert = useRef(schluessel);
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
    const daten = wertRef.current;
    const sig = JSON.stringify(daten);
    if (sig === gespeichert.current) {
      setStand({ status: "gespeichert", um: zuletztUm.current });
      return true;
    }
    const grund = pruefeRef.current(daten);
    if (grund) {
      setStand({ status: "wartet", grund });
      return false;
    }
    setStand({ status: "speichert" });
    const dieser = (async () => {
      try {
        const r = await speichereRef.current(daten);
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
      setStand(JSON.stringify(wertRef.current) === sig ? { status: "gespeichert", um: zuletztUm.current } : { status: "ungespeichert" });
    }
    return ok;
  }, []);

  useEffect(() => {
    if (schluessel === gespeichert.current) {
      anhalten();
      if (!lauf.current) setStand((s) => (s.status === "gespeichert" ? s : { status: "gespeichert", um: zuletztUm.current }));
      return;
    }
    setStand((s) => (s.status === "speichert" ? s : { status: "ungespeichert" }));
    anhalten();
    uhr.current = setTimeout(() => void jetzt(), ruheMs);
    return anhalten;
  }, [schluessel, ruheMs, jetzt]);

  // Wer die Seite innerhalb der Ruhezeit im Modul verlässt (Zurück, Menü), dessen letzter Stand geht trotzdem hinaus.
  useEffect(() => () => {
    if (JSON.stringify(wertRef.current) !== gespeichert.current) void jetzt();
  }, [jetzt]);

  const offen = stand.status !== "gespeichert";
  useEffect(() => {
    if (!offen) return;
    const warnen = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warnen);
    return () => window.removeEventListener("beforeunload", warnen);
  }, [offen]);

  return { stand, jetzt };
}
