"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import s from "./fachblatt/fachblatt.module.css";

/**
 * IDA-538 — EIN TIPP, FERTIG, UND DER RÜCKWEG STEHT DABEI. Statt vorher zu fragen schreibt die Liste
 * sofort und sagt unten, was geschah; „Rückgängig" nimmt es zurück. Wo es keinen Rückweg gibt, darf
 * eine Seite diesen Weg nicht nehmen, sondern fragt vorher.
 */
type Antwort<W> = { ok: true; wert?: W } | { ok: false; fehler: string };
type Zurueck = () => Promise<{ ok: true } | { ok: false; fehler: string }>;
type Meldung = { text: string; fehler?: boolean; zurueck?: Zurueck | null };
export type Tat = {
  laeuft: boolean;
  tue: <W>(
    aktion: () => Promise<Antwort<W>>,
    text: string | ((wert: W) => string),
    zurueck?: (wert: W) => Zurueck | null,
  ) => void;
  sage: (text: string, fehler?: boolean) => void;
  leiste: ReactNode;
};

const STEHT_MS = 12_000;
const FEHLER = "Das konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

export function useTat(): Tat {
  const [meldung, setMeldung] = useState<Meldung | null>(null);
  const [laeuft, starte] = useTransition();
  const besetzt = useRef(false);
  const router = useRouter();

  useEffect(() => {
    if (!meldung) return;
    const t = setTimeout(() => setMeldung(null), STEHT_MS);
    return () => clearTimeout(t);
  }, [meldung]);

  function fahre<W>(aktion: () => Promise<Antwort<W>>, danach: (wert: W) => Meldung): void {
    if (besetzt.current) return;
    besetzt.current = true;
    starte(async () => {
      try {
        const r = await aktion();
        if (r.ok) {
          setMeldung(danach(("wert" in r ? r.wert : undefined) as W));
          router.refresh();
        } else setMeldung({ text: r.fehler, fehler: true });
      } catch {
        setMeldung({ text: FEHLER, fehler: true });
      } finally {
        besetzt.current = false;
      }
    });
  }

  const m = meldung;
  return {
    laeuft,
    tue: (aktion, text, zurueck) => fahre(aktion as () => Promise<Antwort<never>>, (wert) => ({
      text: typeof text === "function" ? text(wert) : text, zurueck: zurueck?.(wert) ?? null,
    })),
    sage: (text, fehler) => setMeldung({ text, fehler }),
    leiste: (
      <div className={s.meldeplatz} role={m?.fehler ? "alert" : "status"}>
        {m ? (
          <div className={s.meldung} data-fehler={m.fehler || undefined} data-rolle="tat-meldung">
            <span>{m.text}</span>
            <div>
              {m.zurueck ? (
                <button type="button" disabled={laeuft} onClick={() => fahre(m.zurueck!, () => ({ text: "Rückgängig gemacht" }))}>Rückgängig</button>
              ) : null}
              <button type="button" aria-label="Meldung schließen" onClick={() => setMeldung(null)}><Icons8Ikone name="close" groesse={16} /></button>
            </div>
          </div>
        ) : null}
      </div>
    ),
  };
}
