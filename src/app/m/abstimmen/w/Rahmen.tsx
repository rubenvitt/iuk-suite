import type { ReactNode } from "react";
import s from "./stimmzettel.module.css";

/*
 * Bausteine der Stimmabgabe, die Server- und Client-Seite teilen. KEIN `"use client"` und keine
 * Serverabhängigkeit: `Stimmzettel` und `Wahlkabine` (Client) ziehen `GezaehltZeichen` und `Zustand` mit, die
 * Seiten (Server) und die öffentliche Umfrage `Rahmen`. Reines Markup, Inline-SVG statt Zeichenpaket (Falle 7, Routenbudget).
 */

/** Fahne, Blatt, Kopf. Die Fahne ist eine der zwei Stellen mit Suite-Rot (die andere: das Wortzeichen). */
export function Rahmen({ kicker, titel, children }: { kicker: string; titel: string; children?: ReactNode }) {
  return (
    <div className="ab-seite">
      <div className="ab-fahne" aria-hidden="true" />
      <div className="ab-blatt">
        <header className="ab-kopf">
          <p className="ab-kicker">
            {kicker}
            <span className="ab-wortzeichen">Einsatzbereit</span>
          </p>
          <h1 className="ab-titel">{titel}</h1>
        </header>
        {children}
      </div>
    </div>
  );
}

/**
 * Ein Zustand ohne Stimmzettel (Code unbekannt, benutzt, Wahl beendet …): Überschrift, Satz, höchstens ein Weg.
 * Der Weg ist ein Knopf, kein Link: der Code liegt nur im Speicher der Seite (`Wahlkabine`), ein Link müsste ihn in
 * die Adresse schreiben. Nur aus einer Client-Insel zu rendern, sobald `weg` gesetzt ist (Falle 9).
 */
export function Zustand({
  titel,
  text,
  weg,
}: {
  titel: string;
  text?: string;
  weg?: { text: string; onClick: () => void };
}) {
  return (
    <Rahmen kicker="Geheime Wahl" titel={titel}>
      <div className={s.ende}>
        {text && <p className={s.endeText}>{text}</p>}
        {weg && (
          <button type="button" className={`${s.zweitknopf} ${s.endeLink}`} onClick={weg.onClick}>
            {weg.text}
          </button>
        )}
      </div>
    </Rahmen>
  );
}

/** Ring und Haken in Graphit — kein Grün (keine Bewertung), kein Rot. `aria-hidden`: die Überschrift sagt es. */
export function GezaehltZeichen() {
  return (
    <svg className={s.zeichen} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="30" strokeWidth="1.5" />
      <path
        className={s.zeichenHaken}
        d="M20 33.5 28.5 42 45 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
