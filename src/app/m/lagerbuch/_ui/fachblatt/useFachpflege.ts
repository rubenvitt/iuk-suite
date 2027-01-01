"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { fachpflege, fachpflegeRueckgaengig } from "../../_actions/faecher";
import type { FachpflegeErgebnis, Tat, Ziel } from "../../_lib/fachpflege";

/**
 * IDA-538 — SPEICHERN BEIM TUN, mit Rückgängig. Jede Änderung auf dem Blatt läuft durch `tue`: der
 * Server schreibt, die Meldung nennt das Ergebnis und trägt „Rückgängig" und, wo es passt, „Für alle".
 *
 * ⚠️ EINE ÄNDERUNG NACH DER ANDEREN (`kette`). Zwei schnelle Taten überholten sich sonst, und die
 * zweite rechnete auf einem Stand, den die erste gerade ändert.
 */
export type Meldung = {
  text: string;
  fehler?: boolean;
  zurueck?: string | null;
  /** Was die Änderung für alle Einheiten der Vorlage übernimmt. */
  weiter?: { text: string; tat: Tat; danach: string } | null;
};

const STEHT_MS = 12_000;
const FEHLER = "Das konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

export type Fachpflege = {
  meldung: Meldung | null;
  schliesse: () => void;
  laeuft: boolean;
  tue: (tat: Tat, text: string | ((w: FachpflegeErgebnis) => string), nach?: string | null, anderes?: Ziel) => Promise<FachpflegeErgebnis | null>;
  rueckgaengig: (kennung: string) => void;
};

export function useFachpflege(ziel: Ziel, vorlage: { name: string; geteilt: boolean } | null): Fachpflege {
  const [meldung, setMeldung] = useState<Meldung | null>(null);
  const [laeuft, starte] = useTransition();
  const kette = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!meldung) return;
    const t = setTimeout(() => setMeldung(null), STEHT_MS);
    return () => clearTimeout(t);
  }, [meldung]);

  const reihe = useCallback(<T,>(aktion: () => Promise<T>): Promise<T> => {
    const p = kette.current.then(aktion, aktion);
    kette.current = p.catch(() => undefined);
    starte(async () => { await p.catch(() => undefined); });
    return p;
  }, []);

  const tue = useCallback<Fachpflege["tue"]>((tat, text, nach, anderes) => reihe(async () => {
    try {
      const r = await fachpflege({ ziel: anderes ?? { art: ziel.art, id: ziel.id }, tat, ...(nach ? { nach } : {}) });
      if (!r.ok) {
        setMeldung({ text: r.fehler, fehler: true });
        return null;
      }
      const weiter: Meldung["weiter"] = !vorlage ? null
        : r.wert.fuerAlle.length > 0
          ? { text: vorlage.geteilt ? `Für alle ${vorlage.name}` : "Auch in die Vorlage", tat: { art: "fuer-alle", ids: r.wert.fuerAlle }, danach: `Gilt jetzt für alle ${vorlage.name}` }
          : ziel.art === "vorlage" && vorlage.geteilt && ["soll", "dazu", "dazu-neu", "legen"].includes(tat.art)
            ? { text: "Auf alle übertragen", tat: { art: "uebertragen" }, danach: "Auf alle übertragen" }
            : null;
      const satz = typeof text === "function" ? text(r.wert) : text;
      setMeldung(r.wert.zurueck || weiter ? { text: satz, zurueck: r.wert.zurueck, weiter } : null);
      return r.wert;
    } catch {
      setMeldung({ text: FEHLER, fehler: true });
      return null;
    }
  }), [reihe, vorlage, ziel.art, ziel.id]);

  const rueckgaengig = useCallback((kennung: string) => {
    setMeldung(null);
    void reihe(async () => {
      try {
        const r = await fachpflegeRueckgaengig(kennung);
        setMeldung(r.ok ? { text: "Rückgängig gemacht" } : { text: r.fehler, fehler: true });
      } catch {
        setMeldung({ text: FEHLER, fehler: true });
      }
    });
  }, [reihe]);

  return { meldung, schliesse: useCallback(() => setMeldung(null), []), laeuft, tue, rueckgaengig };
}
