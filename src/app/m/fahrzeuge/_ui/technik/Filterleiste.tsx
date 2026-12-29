"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Select } from "antd";
import { ZEITRAEUME } from "../../_lib/technik/eingabe";
import s from "./technik.module.css";

export interface Filterwahl {
  /** Name in der Adresse (`?fahrzeug=…`). */
  name: string;
  beschriftung: string;
  alle: string;
  optionen: readonly { value: string; label: string }[];
}

/**
 * Die Filter über Meldungs- und Checkliste (IDA-490). Der Stand steht in der Adresse, gefiltert wird auf
 * dem Server — so führt „Alle Checks dieses Fahrzeugs“ aus der Akte direkt in die gefilterte Liste
 * (`/checks?fahrzeug=…`). Der Zeitraum ist immer dabei.
 */
export function Filterleiste({ basis, wahl, werte }: { basis: string; wahl: readonly Filterwahl[]; werte: Record<string, string | null> }) {
  const router = useRouter();
  const [laeuft, starte] = useTransition();
  const setze = (name: string, wert: string | null) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...werte, [name]: wert })) if (v) q.set(k, v);
    const query = q.toString();
    starte(() => router.replace(query ? `${basis}?${query}` : basis, { scroll: false }));
  };
  const alle = [...wahl, { name: "zeitraum", beschriftung: "Zeitraum", alle: "Gesamter Zeitraum", optionen: ZEITRAEUME.map((z) => ({ value: z.wert, label: z.text })) }];
  return (
    <div className={s.filter} role="group" aria-label="Filter" aria-busy={laeuft}>
      {alle.map((w) => (
        <Select
          key={w.name}
          aria-label={w.beschriftung}
          value={werte[w.name] ?? ""}
          onChange={(v: string) => setze(w.name, v || null)}
          options={[{ value: "", label: w.alle }, ...w.optionen]}
          showSearch={w.optionen.length > 8 ? { optionFilterProp: "label" } : false}
          style={{ width: "100%" }}
        />
      ))}
    </div>
  );
}
