"use client";

import { useRef, useState, useTransition } from "react";
import { App } from "antd";
import type { ActionAusgang, FeldFehler } from "../../_lib/actionErgebnis";

/** Die Aktion kam nicht an oder warf (Netz weg, neuer Stand ausgerollt): keine Fehlerseite, nur der Satz. */
export const NICHT_GESPEICHERT = "Ob gespeichert wurde, ist unklar. Bitte die Seite neu laden und nachsehen, bevor du es noch einmal versuchst.";

/**
 * Eine Server Action mit Sperre gegen Doppelklick, Erfolgsmeldung und Feldfehlern (eigene Fassung des
 * Hakens aus der Gerätewartung: kein modulübergreifender Import). Nach Erfolg kommt die Akte über die
 * Props neu, weil die Actions `revalidatePath` rufen.
 *
 * `stand`: die Angaben des Formulars, Schlüssel wie im Schema. Ein Feldfehler gilt nur, solange sein Wert der
 * abgeschickte ist; wer das Feld ändert, sieht die Markierung nicht mehr. `feldId`: Element, das nach einer
 * Ablehnung den Fokus bekommt (das erste gemeldete Feld).
 */
export function useAktion(stand: object = {}, feldId?: (feld: string) => string) {
  const { message } = App.useApp();
  const [laeuft, starte] = useTransition();
  const [gemeldet, setGemeldet] = useState<{ fehler: FeldFehler; stand: object }>({ fehler: {}, stand: {} });
  const sperre = useRef(false);
  const fuehreAus = (aktion: () => Promise<ActionAusgang>, erfolg: string, danach?: () => void) => {
    if (sperre.current) return;
    sperre.current = true;
    starte(async () => {
      try {
        const r = await aktion();
        if (r.ok) {
          setGemeldet({ fehler: {}, stand });
          message.success(erfolg);
          danach?.();
        } else {
          setGemeldet({ fehler: r.feldFehler ?? {}, stand });
          message.error(r.fehler);
          const erstes = Object.keys(r.feldFehler ?? {})[0];
          if (erstes && feldId) document.getElementById(feldId(erstes))?.focus();
        }
      } catch {
        message.error(NICHT_GESPEICHERT);
      } finally {
        sperre.current = false;
      }
    });
  };
  const feldFehler: FeldFehler = Object.fromEntries(
    Object.entries(gemeldet.fehler).filter(([pfad]) => Object.is(wertAn(stand, pfad), wertAn(gemeldet.stand, pfad))));
  return { laeuft, feldFehler, fuehreAus };
}

/** „kategorien.0.titel“ → der Wert dort, `undefined`, wenn es die Stelle nicht gibt. */
function wertAn(stand: unknown, pfad: string): unknown {
  return pfad.split(".").reduce<unknown>((w, teil) => (w as Record<string, unknown> | null | undefined)?.[teil], stand);
}

export type Aktion = ReturnType<typeof useAktion>;

/** Der Feldfehler der Server Action als Props für `Form.Item`. */
export function feldHilfe(feldFehler: FeldFehler, feld: string): { validateStatus?: "error"; help?: string } {
  // Listenfelder meldet die Action je Stelle („staerke.0“, „besonderheiten.3“): der erste Satz steht am Feld.
  const satz = feldFehler[feld] ?? Object.entries(feldFehler).find(([k]) => k.startsWith(`${feld}.`))?.[1];
  return satz ? { validateStatus: "error", help: satz } : {};
}
