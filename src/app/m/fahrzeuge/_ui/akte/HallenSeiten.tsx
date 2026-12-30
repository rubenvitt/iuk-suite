"use client";

import { Children, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** So lange steht eine Seite der Hallentafel, bevor die nächste kommt. */
export const SEITE_MS = 15_000;
/** Wie lange die Tafel für alle ihre Seiten braucht; `HallenSchirm` wechselt die Ansicht erst danach. */
export const SeitenDauer = createContext<(ms: number) => void>(() => {});
/** Platz, den der Seitenzähler unter den Zeilen braucht, sobald die Tafel blättert. */
export const ZAEHLER_PX = 48;

/**
 * Teilt Zeilen mit den Höhen `hoehen` (px, samt Abstand) auf Seiten auf. Passt alles in `platz`, bleibt es
 * eine Seite; sonst zieht der Seitenzähler `ZAEHLER_PX` ab. Jede Seite trägt mindestens eine Zeile, auch
 * eine, die allein zu hoch ist. Ergebnis: der Index der ersten Zeile jeder Seite.
 */
export function seitenAufteilen(hoehen: readonly number[], platz: number): number[] {
  if (hoehen.reduce((summe, h) => summe + h, 0) <= platz) return [0];
  const verfuegbar = platz - ZAEHLER_PX;
  const anfaenge = [0];
  let belegt = 0;
  hoehen.forEach((h, i) => {
    if (belegt > 0 && belegt + h > verfuegbar) {
      anfaenge.push(i);
      belegt = 0;
    }
    belegt += h;
  });
  return anfaenge;
}

/** Misst alle Zeilen des (vollständigen) Körpers und den Platz, der ihnen auf dem Schirm bleibt. */
function messen(koerper: HTMLTableSectionElement): number[] {
  const tabelle = koerper.closest("table");
  const abstand = tabelle ? Number.parseFloat(getComputedStyle(tabelle).borderSpacing.split(" ").at(-1) ?? "") || 0 : 0;
  const hoehen = Array.from(koerper.rows, (zeile) => zeile.getBoundingClientRect().height + abstand);
  const box = koerper.getBoundingClientRect();
  // Unter der Tabelle steht nur noch der Rand der Fläche.
  const flaeche = koerper.closest("main");
  const unten = flaeche ? Number.parseFloat(getComputedStyle(flaeche).paddingBottom) || 0 : 0;
  return seitenAufteilen(hoehen, window.innerHeight - (box.top + window.scrollY) - unten);
}

/**
 * Der Körper der Hallentafel, seitenweise: passen nicht alle Fahrzeuge auf den Schirm, zeigt er so viele
 * Zeilen, wie hineinpassen, und blättert im Takt weiter. Die Zeilen kommen fertig vom Server (`children`);
 * gemessen wird an den echten Zeilen, nicht an einer angenommenen Höhe, denn eine Zeile mit Marke oder
 * zweizeiligem Termin ist höher. Zum Messen steht kurz der ganze Körper da (vor dem Zeichnen, also
 * unsichtbar), ebenso im Server-HTML. Neu gemessen wird nach Laden der Schriften, bei geänderter
 * Fenstergröße und nach jedem Neuladen der Stände (`router.refresh`); die Seite bleibt dabei stehen.
 */
export function HallenSeiten({ children, className }: { children: ReactNode; className?: string }) {
  const zeilen = Children.toArray(children);
  const koerper = useRef<HTMLTableSectionElement>(null);
  const [anfaenge, setAnfaenge] = useState<number[] | null>(null);
  const [seite, setSeite] = useState(0);
  const [gemessenFuer, setGemessenFuer] = useState(children);

  // Neue Zeilen vom Server: vor dem Zeichnen neu messen.
  if (gemessenFuer !== children) {
    setGemessenFuer(children);
    setAnfaenge(null);
  }

  useLayoutEffect(() => {
    if (anfaenge === null && koerper.current) setAnfaenge(messen(koerper.current));
  }, [anfaenge]);

  useEffect(() => {
    const neu = () => setAnfaenge(null);
    window.addEventListener("resize", neu);
    let aktiv = true;
    document.fonts?.ready.then(() => { if (aktiv) neu(); }, () => {});
    return () => {
      aktiv = false;
      window.removeEventListener("resize", neu);
    };
  }, []);

  const seiten = anfaenge?.length ?? 1;
  const aktuell = Math.min(seite, seiten - 1);

  useEffect(() => {
    if (seiten < 2) return;
    const t = setInterval(() => setSeite((s) => (Math.min(s, seiten - 1) + 1) % seiten), SEITE_MS);
    return () => clearInterval(t);
  }, [seiten]);

  // Während des Messens nichts melden, sonst finge der Wechsel mit jedem Takt von vorn an.
  const melde = useContext(SeitenDauer);
  const gemessen = anfaenge !== null;
  useEffect(() => { if (gemessen) melde(seiten * SEITE_MS); }, [gemessen, seiten, melde]);

  const sichtbar = anfaenge === null ? zeilen : zeilen.slice(anfaenge[aktuell], anfaenge[aktuell + 1] ?? zeilen.length);
  return (
    <>
      <tbody ref={koerper} className={className}>{sichtbar}</tbody>
      {seiten > 1 ? (
        <tfoot>
          <tr><td colSpan={6} data-rolle="hallen-seite">Seite {aktuell + 1} von {seiten}</td></tr>
        </tfoot>
      ) : null}
    </>
  );
}
