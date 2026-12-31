"use client";

import { useState } from "react";
import { MELDUNG_STATUS_WORT, type BekannteMeldung } from "../../_lib/technik/typen";
import { zeitText } from "../technik/teile";
import s from "./check.module.css";

/** Die Farbe eines gewählten Knopfs — nie Rot (Falle 3). */
export type Ton = "ok" | "gelb" | "tinte";

/**
 * Eine Wahl aus wenigen Knöpfen, wie im Check des Lagerbuchs: große Flächen im Raster, die gewählte gefüllt.
 * Eigenes Markup statt antd, damit Bediendichte und Farben die des Helfer-Wegs sind (Falle 5).
 */
export function Wahl<T extends string>({ name, wert, optionen, onWahl, spalten }: {
  name: string; wert: T | null; spalten: 1 | 2 | 3 | 4;
  optionen: { wert: T; text: string; ton?: Ton }[]; onWahl: (w: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className={s.wahl} data-spalten={spalten}>
      {optionen.map((o) => (
        <button
          key={o.wert} type="button" role="radio" aria-checked={wert === o.wert} className={s.wahlKnopf}
          data-ton={o.ton ?? "tinte"} onClick={() => onWahl(o.wert)}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** Mehrere Antworten im selben Raster („Vorne links, Hinten links“), als Text mit Komma geführt. */
export function Mehrfachwahl({ name, wert, optionen, onWahl }: { name: string; wert: string; optionen: readonly string[]; onWahl: (w: string) => void }) {
  const an = new Set(wert.split(", "));
  return (
    <div role="group" aria-label={name} className={s.wahl} data-spalten={optionen.length === 3 ? 3 : 2}>
      {optionen.map((o) => (
        <button
          key={o} type="button" aria-pressed={an.has(o)} className={s.wahlKnopf}
          onClick={() => onWahl(optionen.filter((x) => (x === o ? !an.has(x) : an.has(x))).join(", "))}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export type Antwort = { ok: true; checkId?: string; meldungId?: string } | { ok: false; fehler: string; feld?: string };

/** Eine Antwort der Route oder ein Wurf (nicht angekommen: `useEntwurf` versucht es erneut). */
export async function sendeAnRoute(url: string, daten: FormData): Promise<Antwort> {
  const r = await fetch(url, { method: "POST", body: daten });
  const a = (await r.json().catch(() => null)) as Antwort | null;
  if (!a || typeof a.ok !== "boolean") throw new Error(`Keine Antwort der Route (HTTP ${r.status})`);
  return a;
}

/** Die offenen Meldungen als Stichpunkte; ein Tipp klappt Beschreibung und Fotos auf. */
export function BekannteMaengel({ liste }: { liste: BekannteMeldung[] }) {
  const [offen, setOffen] = useState<string | null>(null);
  if (liste.length === 0) return null;
  return (
    <ul className={s.bekanntListe} aria-label="Bekannte Mängel">
      {liste.map((b) => (
        <li key={b.id} className={s.bekannt} data-rolle="bekannt" data-meldung={b.id}>
          <button type="button" className={s.bekanntKnopf} aria-expanded={offen === b.id} onClick={() => setOffen(offen === b.id ? null : b.id)}>
            <span><span className={s.bekanntKurz}>{b.kurz}</span> · {MELDUNG_STATUS_WORT[b.status]}</span>
          </button>
          {offen === b.id && (
            <div className={s.bekanntDetail} data-rolle="bekannt-detail">
              <span>{b.beschreibung}</span>
              {b.schadensstelle ? <span className={s.unter}>Schadensstelle: {b.schadensstelle}</span> : null}
              <span className={s.unter}>Gemeldet {zeitText(b.gemeldetAm)}{b.punktTitel ? ` · ${b.punktTitel}` : ""}</span>
              {b.fotos > 0 && (
                <div className={s.fotos}>
                  {Array.from({ length: b.fotos }, (_, n) => (
                    // eslint-disable-next-line @next/next/no-img-element -- Foto aus der eigenen Route, ohne Bildoptimierung
                    <a key={n} href={`/technik/foto?m=${encodeURIComponent(b.id)}&n=${n}`} target="_blank" rel="noreferrer"><img src={`/technik/foto?m=${encodeURIComponent(b.id)}&n=${n}`} alt={`Foto ${n + 1}`} className={s.foto} /></a>
                  ))}
                </div>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
