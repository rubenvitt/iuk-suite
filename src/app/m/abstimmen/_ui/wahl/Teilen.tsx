"use client";

import { useId, useState } from "react";
import { bildDateiname, WENIGE_STIMMEN, wenigeStimmen } from "../../_lib/wahl/ergebnisAnzeige";
import s from "./teilen.module.css";

type Format = "hoch" | "quer";

const FORMATE: { wert: Format; titel: string; text: string }[] = [
  { wert: "hoch", titel: "Hochformat", text: "1080 × 1350, für Messenger" },
  { wert: "quer", titel: "Querformat", text: "1200 × 630, für Folien und Links" },
];

const NICHT_GELADEN = "Das Bild ließ sich nicht laden. Versuch es noch einmal.";

/** Lädt eine Datei herunter, ohne die Seite zu verlassen. */
function herunterladen(href: string, dateiname: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = dateiname;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * „Bild herunterladen“ und „Teilen“ für das Ergebnisbild (Spec Teil 1). Teilen nimmt die Web Share API mit
 * Datei (`navigator.canShare({ files })`), wo es sie gibt — am Telefon also das System-Teilen-Blatt —, sonst
 * lädt es das Bild herunter. Ohne antd: dieselbe Insel steht in der Verwaltung und auf dem öffentlichen
 * Ergebnislink (`flaeche` wählt nur die Bediendichte, Falle 4).
 *
 * Format als echte Radiogruppe (ein Tabstop, Pfeiltasten wählen nativ), die Vorschau zeigt das gewählte.
 */
export function Teilen({
  bild,
  titel,
  abgegeben,
  flaeche,
}: {
  /**
   * Pfad des Bildes ohne Suchparameter, **relativ zur Seite** (`<id>/ergebnis.png` auf `…/wahlen/<id>`): so
   * stimmt er am Modul-Host (`/wahlen/<id>`) wie auf jedem Suite-Host (`/m/abstimmen/wahlen/<id>`), ohne dass
   * der Server den Präfix kennt — derselbe Weg wie beim Beamer, aber auch im Server-HTML richtig.
   */
  bild: string;
  titel: string;
  abgegeben: number;
  flaeche: "verwaltung" | "oeffentlich";
}) {
  const name = useId();
  const [format, setFormat] = useState<Format>("hoch");
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const href = `${bild}?format=${format}`;
  const dateiname = bildDateiname(titel, format);

  async function teilen() {
    setMeldung(null);
    setLaeuft(true);
    try {
      const antwort = await fetch(href);
      if (!antwort.ok) throw new Error(String(antwort.status));
      const datei = new File([await antwort.blob()], dateiname, { type: "image/png" });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [datei] })) {
        await navigator.share({ files: [datei], title: titel });
      } else {
        const url = URL.createObjectURL(datei);
        herunterladen(url, dateiname);
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch (e) {
      // Abgebrochenes Teilen-Blatt ist kein Fehler.
      if (!(e instanceof DOMException && e.name === "AbortError")) setMeldung(NICHT_GELADEN);
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <div className={s.teilen} data-flaeche={flaeche}>
      <fieldset className={s.formate}>
        <legend className={s.legende}>Format</legend>
        {FORMATE.map((f) => (
          <label key={f.wert} className={s.format}>
            <input type="radio" name={name} value={f.wert} checked={format === f.wert} onChange={() => setFormat(f.wert)} />
            <span className={s.formatTitel}>{f.titel}</span>
            <span className={s.formatText}>{f.text}</span>
          </label>
        ))}
      </fieldset>

      <div className={s.vorschau} data-format={format}>
        {/* eslint-disable-next-line @next/next/no-img-element -- gezeichnetes PNG der eigenen Route, kein Bildoptimierer */}
        <img src={href} alt={`Ergebnisbild „${titel}“`} loading="lazy" />
      </div>

      <div className={s.knoepfe}>
        <button type="button" className={s.knopf} onClick={() => void teilen()} aria-busy={laeuft || undefined} disabled={laeuft}>
          Teilen
        </button>
        <a className={s.zweitknopf} href={href} download={dateiname}>
          Bild herunterladen
        </a>
      </div>

      <p className={s.meldung} role="status">{meldung}</p>
      {wenigeStimmen(abgegeben) ? <p className={s.hinweis}>{WENIGE_STIMMEN}</p> : null}
    </div>
  );
}
