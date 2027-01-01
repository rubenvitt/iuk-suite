"use client";

import Link from "next/link";
import { ConfigProvider } from "antd";
import type { Pille } from "../_lib/standortWerte";
import modul from "./verwaltung.module.css";
import p from "./pillen.module.css";

export { standortWerte } from "../_lib/standortWerte";

/**
 * IDA-538 — EINE AUSWAHL, ALLE MÖGLICHKEITEN SICHTBAR. Ersetzt Dropdowns und Spaltenfilter der
 * Verwaltung. Die Zahl steht als Text hinter dem Wort, damit niemand eine Farbe deuten muss.
 */
export type { Pille };

const Inhalt = ({ text, zahl }: { text: string; zahl?: number }) => (
  <>{text}{zahl ? <span className={p.zahl}>{zahl}</span> : null}</>
);

/** Was `Form.Item` und `StammdatenEingabe` einem Feld mit Fehlersatz mitgeben. */
export type FeldMarke = { "aria-describedby"?: string; "aria-invalid"?: boolean | "true" };

export function Pillen<T extends string>({ name, wert, werte, onWert, disabled, marke }: {
  name: string; wert: T | null; werte: readonly Pille<T>[]; onWert: (wert: T) => void; disabled?: boolean; marke?: FeldMarke;
}) {
  return (
    <div className={p.pillen} role="group" aria-label={name} aria-describedby={marke?.["aria-describedby"]} data-ungueltig={marke?.["aria-invalid"] ? true : undefined}>
      {werte.map((w) => (
        <button key={w.wert} type="button" className={p.pille} disabled={disabled} aria-pressed={w.wert === wert} onClick={() => onWert(w.wert)}>
          <Inhalt {...w} />
        </button>
      ))}
    </div>
  );
}

/** Dieselbe Reihe als Links, wenn jede Ansicht ihre eigene Adresse hat. */
export function LinkPillen({ name, wert, werte }: {
  name: string; wert: string | null; werte: readonly (Pille & { href: string })[];
}) {
  return (
    <nav className={p.pillen} aria-label={name}>
      {werte.map(({ href, ...w }) => (
        <Link key={w.wert} href={href} className={p.pille} aria-current={w.wert === wert ? "page" : undefined}>
          <Inhalt {...w} />
        </Link>
      ))}
    </nav>
  );
}

/** Als Feld in einem antd-Formular; `leer` ist der Knopf für „nichts davon". */
export function PillenFeld({ name, werte, leer, value, onChange, disabled, ...marke }: {
  name: string; werte: readonly Pille[]; leer?: string; value?: string | null; onChange?: (wert: string | null) => void; disabled?: boolean;
} & FeldMarke) {
  const { componentDisabled } = ConfigProvider.useConfig();
  return (
    <div className={`${modul.modul} ${p.feld}`}>
      <Pillen
        name={name} wert={value ?? (leer ? "" : null)} werte={leer ? [{ wert: "", text: leer }, ...werte] : werte}
        disabled={disabled || componentDisabled} marke={marke} onWert={(w) => onChange?.(w === "" ? null : w)}
      />
    </div>
  );
}

/** Die Fächer einer Einheit als Pillen; ein gespeichertes Fach, das es nicht mehr gibt, bleibt wählbar. */
export const fachWerte = (faecher: readonly string[], jetzt?: string | null): Pille[] =>
  (jetzt && !faecher.includes(jetzt) ? [...faecher, jetzt] : faecher).map((f) => ({ wert: f, text: f }));

export const GERAET_KLASSEN: readonly Pille[] = [{ wert: "medizin", text: "Medizinisches Gerät" }, { wert: "objekt", text: "Objekt" }];
