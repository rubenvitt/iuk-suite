"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";

/** So lange steht eine Seite der Hallentafel, bevor die nächste kommt. */
export const SEITE_MS = 15_000;
/** Höhe einer Zeile samt Abstand (px); danach richtet sich, wie viele Fahrzeuge auf den Schirm passen. */
export const ZEILE_PX = 96;
/** Platz unter der Tabelle (Fuß, Seitenzähler, Rand), den die Zeilen nicht belegen dürfen. */
const FUSS_PX = 120;

/** Wie viele Zeilen ab `oben` (Oberkante des Körpers) in einen Schirm der Höhe `hoehe` passen — mindestens eine. */
export function zeilenProSeite(hoehe: number, oben: number): number {
  return Math.max(1, Math.floor((hoehe - oben - FUSS_PX) / ZEILE_PX));
}

/**
 * Der Körper der Hallentafel, seitenweise: passen nicht alle Fahrzeuge auf den Schirm, zeigt er so viele
 * Zeilen, wie die Höhe zulässt, und blättert im Takt weiter. Die Zeilen kommen fertig vom Server
 * (`children`); vor dem Messen, also im Server-HTML, stehen alle da. Beim Neuladen der Stände
 * (`router.refresh`) bleibt die Seite stehen, wo sie ist.
 */
export function HallenSeiten({ children, className }: { children: ReactNode; className?: string }) {
  const zeilen = Children.toArray(children);
  const bezug = useRef<HTMLTableSectionElement>(null);
  const [proSeite, setProSeite] = useState<number | null>(null);
  const [seite, setSeite] = useState(0);

  useEffect(() => {
    const messen = () => {
      const oben = bezug.current?.getBoundingClientRect().top ?? 0;
      setProSeite(zeilenProSeite(window.innerHeight, oben + window.scrollY));
    };
    messen();
    window.addEventListener("resize", messen);
    return () => window.removeEventListener("resize", messen);
  }, []);

  const groesse = proSeite ?? Math.max(1, zeilen.length);
  const seiten = Math.max(1, Math.ceil(zeilen.length / groesse));
  const aktuell = Math.min(seite, seiten - 1);

  useEffect(() => {
    if (seiten < 2) return;
    const t = setInterval(() => setSeite((s) => (Math.min(s, seiten - 1) + 1) % seiten), SEITE_MS);
    return () => clearInterval(t);
  }, [seiten]);

  return (
    <>
      <tbody ref={bezug} className={className}>{zeilen.slice(aktuell * groesse, (aktuell + 1) * groesse)}</tbody>
      {seiten > 1 ? (
        <tfoot>
          <tr><td colSpan={6} data-rolle="hallen-seite">Seite {aktuell + 1} von {seiten}</td></tr>
        </tfoot>
      ) : null}
    </>
  );
}
