"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { App, type FormInstance } from "antd";
import type { Ergebnis } from "../_lib/typen";

/** Die Aktion kam nicht an oder warf (Netz weg, neuer Stand ausgerollt): keine Fehlerseite, nur der Satz. */
export const NICHT_GESPEICHERT = "Ob gespeichert wurde, ist unklar. Bitte die Seite neu laden und nachsehen, bevor du es noch einmal versuchst.";

/**
 * Eine Server Action mit Sperre gegen Doppelklick, Erfolgsmeldung und Feldfehlern. Nach Erfolg lädt die
 * Seite über `revalidatePath` neu.
 */
export function useAktion() {
  const { message } = App.useApp();
  const [laeuft, starte] = useTransition();
  const [feldFehler, setFeldFehler] = useState<Record<string, string>>({});
  const sperre = useRef(false);
  const fuehreAus = (aktion: () => Promise<Ergebnis>, erfolg: string | null, danach?: (r: Extract<Ergebnis, { ok: true }>) => void) => {
    if (sperre.current) return;
    sperre.current = true;
    starte(async () => {
      try {
        const r = await aktion();
        if (r.ok) {
          setFeldFehler({});
          const text = r.text ?? erfolg;
          if (text) message.success(text);
          danach?.(r);
        } else {
          setFeldFehler(r.feldFehler ?? {});
          message.error(r.fehler);
        }
      } catch {
        message.error(NICHT_GESPEICHERT);
      } finally {
        sperre.current = false;
      }
    });
  };
  /** Eine Änderung am Feld nimmt seine Markierung weg. */
  const geaendert = (feld: string) => setFeldFehler((alt) => (alt[feld] ? Object.fromEntries(Object.entries(alt).filter(([k]) => k !== feld)) : alt));
  return { laeuft, feldFehler, setFeldFehler, geaendert, fuehreAus };
}

/**
 * Setzt die Sätze des Servers an die Felder des Formulars und den Fokus ins erste. Die Rückgabe gehört in
 * `onValuesChange`: ein Feld ohne `rules` verliert seinen Satz beim Ändern sonst nicht.
 */
export function useFormFehler<W>(form: FormInstance<W>, feldFehler: Record<string, string>): (geaendert: object) => void {
  useEffect(() => {
    const felder = form.getFieldsError().map(({ name }) => ({ name, errors: [feldFehler[name.join(".")]].filter(Boolean) }));
    form.setFields(felder as Parameters<typeof form.setFields>[0]);
    const erstes = felder.find((f) => f.errors.length);
    if (erstes) form.focusField(erstes.name as Parameters<typeof form.focusField>[0]);
  }, [form, feldFehler]);
  return (geaendert) => form.setFields(Object.keys(geaendert).map((name) => ({ name, errors: [] })) as unknown as Parameters<typeof form.setFields>[0]);
}
