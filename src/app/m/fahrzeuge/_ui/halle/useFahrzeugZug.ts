"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { SCHWELLE } from "./Leinwand";

/** So lange bleibt ein Finger liegen, bis er das Fahrzeug greift; vorher rollt oder schwenkt er. */
const HALTEN_MS = 220;

export interface FahrzeugZug { fahrzeugId: string; x: number; y: number; ueber: string | null }

const ablageBei = (x: number, y: number): string | null =>
  document.elementFromPoint?.(x, y)?.closest("[data-ablage]")?.getAttribute("data-ablage") ?? null;

/**
 * Ein Fahrzeug ziehen (IDA-497), mit Zeigerereignissen statt HTML5-Ziehen: das kennt kein Telefon. Maus und Stift
 * greifen beim ersten Weg, ein Finger nach kurzem Halten. Abgelegt wird auf `data-ablage`, das getroffene Ziel geht
 * an `ablegen`.
 */
export function useFahrzeugZug(bereich: RefObject<HTMLElement | null>, ablegen: (fahrzeugId: string, ziel: string) => void) {
  const [zug, setZug] = useState<FahrzeugZug | null>(null);
  const aktiv = useRef(false);
  const aufraeumen = useRef<(() => void) | null>(null);
  const ablage = useRef(ablegen);
  useEffect(() => { ablage.current = ablegen; });
  useEffect(() => () => aufraeumen.current?.(), []);
  // Erst ein nicht passives `touchmove` hält die Seite an, während ein Finger das Fahrzeug trägt.
  useEffect(() => {
    const el = bereich.current;
    if (!el) return;
    const halte = (e: Event) => { if (aktiv.current) e.preventDefault(); };
    el.addEventListener("touchmove", halte, { passive: false });
    el.addEventListener("contextmenu", halte);
    return () => { el.removeEventListener("touchmove", halte); el.removeEventListener("contextmenu", halte); };
  }, [bereich]);

  const greife = useCallback((e: PointerEvent, fahrzeugId: string) => {
    if (e.button !== 0 || aufraeumen.current) return;
    const { pointerId, clientX: x0, clientY: y0 } = e;
    const finger = e.pointerType === "touch";
    const hebe = (x: number, y: number) => { aktiv.current = true; setZug({ fahrzeugId, x, y, ueber: ablageBei(x, y) }); };
    const warten = finger ? window.setTimeout(() => hebe(x0, y0), HALTEN_MS) : undefined;
    const fertig = () => {
      window.clearTimeout(warten);
      window.removeEventListener("pointermove", bewege);
      window.removeEventListener("pointerup", lass);
      window.removeEventListener("pointercancel", ende);
      window.removeEventListener("keydown", taste);
      aktiv.current = false;
      aufraeumen.current = null;
      setZug(null);
    };
    const ende = (ev: globalThis.PointerEvent) => { if (ev.pointerId === pointerId) fertig(); };
    const taste = (ev: KeyboardEvent) => { if (ev.key === "Escape") fertig(); };
    const bewege = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (aktiv.current) { hebe(ev.clientX, ev.clientY); return; }
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < SCHWELLE) return;
      if (finger) fertig(); else hebe(ev.clientX, ev.clientY);
    };
    const lass = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const gezogen = aktiv.current;
      const ziel = gezogen ? ablageBei(ev.clientX, ev.clientY) : null;
      fertig();
      if (!gezogen) return;
      // Der Klick nach dem Loslassen gehört noch zum Ziehen.
      const schlucke = (k: MouseEvent) => { k.stopPropagation(); k.preventDefault(); };
      window.addEventListener("click", schlucke, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", schlucke, { capture: true }), 0);
      if (ziel !== null) ablage.current(fahrzeugId, ziel);
    };
    window.addEventListener("pointermove", bewege);
    window.addEventListener("pointerup", lass);
    window.addEventListener("pointercancel", ende);
    window.addEventListener("keydown", taste);
    aufraeumen.current = fertig;
  }, []);
  return { zug, greife };
}
