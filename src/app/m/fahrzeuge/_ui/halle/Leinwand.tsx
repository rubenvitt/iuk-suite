"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";
import { Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { Flaeche } from "../../_lib/halle/regeln";
import type { Rechteck } from "../../_lib/halle/zeichnen";
import s from "./halle.module.css";

/** `k` = Pixel je Zentimeter; `x`/`y` = Lage des Ursprungs im Fenster. */
interface Sicht { k: number; x: number; y: number }
interface Fenster { b: number; h: number }

/** So weit hinaus geht es beim Zeichnen: ein Schirm zeigt dann über 200 m. */
const K_MIN = 0.04;
const K_MAX = 4;
/** Darunter ist die Schrift auf einem Stellplatz nicht mehr zu lesen (Pixel je Zentimeter). */
const K_LESBAR = 0.34;
/** So nah am Rand (Pixel) wandert der Ausschnitt beim Ziehen mit. */
const RAND = 36;
/** Ab so vielen Pixeln ist es ein Ziehen, darunter ein Tippen. */
export const SCHWELLE = 5;

const zwischen = (w: number, min: number, max: number) => Math.min(max, Math.max(min, w));

function eingepasst(r: Rechteck, f: Fenster, luft: number): Sicht {
  const k = zwischen(Math.min((f.b - luft) / r.breite, (f.h - luft) / r.laenge), K_MIN, K_MAX);
  return { k, x: (f.b - r.breite * k) / 2 - r.x * k, y: (f.h - r.laenge * k) / 2 - r.y * k };
}

/** Beim Ansehen bleibt der Plan am Rand hängen, beim Zeichnen lässt er sich weit hinausschieben. */
function begrenzt(v: Sicht, r: Rechteck, f: Fenster, frei: boolean): Sicht {
  const achse = (wert: number, start: number, mass: number, platz: number) => {
    const [px, rest] = [mass * v.k, platz - mass * v.k];
    const lage = wert + start * v.k;
    const neu = frei ? zwischen(lage, -px + 60, platz - 60) : rest >= 0 ? rest / 2 : zwischen(lage, rest, 0);
    return neu - start * v.k;
  };
  return { k: v.k, x: achse(v.x, r.x, r.breite, f.b), y: achse(v.y, r.y, r.laenge, f.h) };
}

/**
 * DAS FENSTER AUF DEN GRUNDRISS (IDA-497): vergrößern mit zwei Fingern, Mausrad und Knöpfen, verschieben mit einem
 * Finger, der Maus oder dem Touchpad. Vergrößert wird die Ebene selbst und nicht ihr Bild: die Schrift bleibt gleich
 * groß, mit mehr Platz steht mehr da.
 *
 * `flaeche` ist das Maß der Ebene, auf das sich die Prozente der Teile beziehen, `rahmen` das, was „Alles zeigen“
 * einpasst. Beim Zeichnen (`zeichnen`) nimmt `beginne` eine Geste an sich; ein zweiter Finger bricht sie ab.
 * Kommt sie an den Rand, wandert der Ausschnitt mit (`amRand`): beim Vergrößern zoomt er hinaus, beim Schieben schwenkt er.
 */
export function Leinwand({ flaeche, rahmen, ebene, zeichnen = false, gesperrt = false, klasse = "", ebenenKlasse = "", stil, ebenenStil, beginne, bewege, beende, brichAb, amRand, tippe, beiSchwenk, children }: {
  flaeche: Flaeche; rahmen: Rechteck; ebene?: RefObject<HTMLDivElement | null>; zeichnen?: boolean; gesperrt?: boolean;
  klasse?: string; ebenenKlasse?: string; stil?: CSSProperties; ebenenStil?: (k: number) => CSSProperties;
  beginne?: (e: PointerEvent) => boolean; bewege?: (e: PointerEvent) => void; beende?: (e: PointerEvent) => void; brichAb?: () => void;
  amRand?: () => { zoom: boolean; quer: boolean; laengs: boolean };
  tippe?: (e: PointerEvent) => void; beiSchwenk?: () => void; children: ReactNode;
}) {
  const fenster = useRef<HTMLDivElement>(null);
  const [mass, setMass] = useState<Fenster | null>(null);
  const [sicht, setSicht] = useState<Sicht | null>(null);
  const zeiger = useRef(new Map<number, { x: number; y: number }>());
  const geste = useRef<{ art: "warten" | "schwenken" | "kneifen" | "fremd"; x: number; y: number; von: Sicht; abstand: number } | null>(null);

  const start = (f: Fenster): Sicht => {
    const v = eingepasst(rahmen, f, zeichnen ? 48 : 0);
    // Am Telefon wäre die ganze Halle unlesbar klein: dann oben links anfangen, „Alles zeigen“ passt sie ein.
    return zeichnen || v.k >= K_LESBAR ? v : begrenzt({ k: K_LESBAR, x: 0, y: 0 }, rahmen, f, false);
  };
  const jetzt = mass ? sicht ?? start(mass) : null;
  const passtGanz = !mass || !jetzt || (rahmen.breite * jetzt.k <= mass.b + 1 && rahmen.laenge * jetzt.k <= mass.h + 1);

  const setze = (v: Sicht) => { if (mass) setSicht(begrenzt(v, rahmen, mass, zeichnen)); };
  const zoome = (faktor: number, um?: { x: number; y: number }, von = jetzt): boolean => {
    if (!mass || !von) return false;
    const klein = zeichnen ? K_MIN : Math.min(eingepasst(rahmen, mass, 0).k, K_LESBAR);
    const k = zwischen(von.k * faktor, Math.max(K_MIN, klein), K_MAX);
    const p = um ?? { x: mass.b / 2, y: mass.h / 2 };
    setze({ k, x: p.x - ((p.x - von.x) / von.k) * k, y: p.y - ((p.y - von.y) / von.k) * k });
    return Math.abs(k - von.k) > 0.0001;
  };
  const ort = (e: { clientX: number; clientY: number }) => {
    const r = fenster.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Mausrad und Touchpad brauchen `preventDefault`; React hängt `wheel` passiv an.
  const rad = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    rad.current = (e) => {
      if (!jetzt) return;
      const maus = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      if (e.ctrlKey || e.metaKey || maus) {
        const schritt = zwischen(e.deltaMode === 0 ? e.deltaY : e.deltaY * 33, -120, 120);
        if (zoome(Math.exp(-schritt * (maus ? 0.0018 : 0.01)), ort(e)) || zeichnen || e.ctrlKey || e.metaKey) e.preventDefault();
        beiSchwenk?.();
      } else if (zeichnen || !passtGanz) {
        e.preventDefault();
        setze({ ...jetzt, x: jetzt.x - e.deltaX, y: jetzt.y - e.deltaY });
        beiSchwenk?.();
      }
    };
  });
  useEffect(() => {
    const el = fenster.current;
    if (!el) return;
    const hoere = (e: WheelEvent) => rad.current(e);
    el.addEventListener("wheel", hoere, { passive: false });
    return () => el.removeEventListener("wheel", hoere);
  }, []);
  // Beim Zeichnen steht die Sicht nach dem ersten Messen fest, sonst spränge sie mit jedem verschobenen Teil.
  const ersteSicht = useRef(start);
  useEffect(() => {
    const el = fenster.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const beobachter = new ResizeObserver(() => {
      const f = { b: el.clientWidth, h: el.clientHeight };
      if (f.b === 0 || f.h === 0) return;
      setMass(f);
      if (zeichnen) setSicht((alt) => alt ?? ersteSicht.current(f));
    });
    beobachter.observe(el);
    return () => beobachter.disconnect();
  }, [zeichnen]);

  // Der Zeiger steht am Rand still und meldet sich nicht mehr: ein Takt schiebt den Ausschnitt und zieht das Teil nach.
  const letzter = useRef<PointerEvent | null>(null);
  const takt = useRef<() => void>(() => {});
  useEffect(() => {
    takt.current = () => {
      const [g, e] = [geste.current, letzter.current];
      if (g?.art !== "fremd" || !e || !mass || !jetzt) return;
      const p = ort(e);
      // Nur wer zum Rand hin zieht, bewegt ihn: ein Griff, der schon dort sitzt, soll beim Antippen ruhig bleiben.
      const zug = (wert: number, start: number, platz: number) =>
        wert < start - 4 ? zwischen(RAND - wert, 0, RAND) : wert > start + 4 ? -zwischen(wert - platz + RAND, 0, RAND) : 0;
      const { zoom, quer, laengs } = amRand?.() ?? { zoom: false, quer: true, laengs: true };
      const [dx, dy] = [quer ? zug(p.x, g.x, mass.b) : 0, laengs ? zug(p.y, g.y, mass.h) : 0];
      if (dx === 0 && dy === 0) return;
      bewege?.(e);
      if (zoom && jetzt.k > K_MIN) zoome(1 - 0.02 * (Math.max(Math.abs(dx), Math.abs(dy)) / RAND));
      else setze({ ...jetzt, x: jetzt.x + dx / 6, y: jetzt.y + dy / 6 });
    };
  });
  useEffect(() => {
    if (!zeichnen) return;
    const uhr = window.setInterval(() => takt.current(), 16);
    return () => window.clearInterval(uhr);
  }, [zeichnen]);

  const zweiFinger = () => {
    const [a, b] = [...zeiger.current.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, abstand: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const runter = (e: PointerEvent<HTMLDivElement>) => {
    if (gesperrt || (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1)) return;
    // Ein neuer erster Zeiger: Reste einer Geste, deren Ende nie ankam, zählen nicht mit.
    if (e.isPrimary !== false) zeiger.current.clear();
    zeiger.current.set(e.pointerId, ort(e));
    if (zeiger.current.size === 2 && jetzt) {
      if (geste.current?.art === "fremd") brichAb?.();
      const m = zweiFinger();
      geste.current = { art: "kneifen", x: m.x, y: m.y, von: jetzt, abstand: m.abstand };
      beiSchwenk?.();
      return;
    }
    if (zeiger.current.size > 1) return;
    const fremd = e.button !== 1 && beginne?.(e) === true;
    if (fremd) fenster.current?.setPointerCapture?.(e.pointerId);
    letzter.current = null;
    geste.current = { art: fremd ? "fremd" : "warten", ...ort(e), von: jetzt ?? { k: 1, x: 0, y: 0 }, abstand: 1 };
  };
  const weiter = (e: PointerEvent<HTMLDivElement>) => {
    const g = geste.current;
    if (!g || g.art === "fremd") { letzter.current = e; bewege?.(e); return; }
    if (gesperrt) { geste.current = null; return; }
    if (!zeiger.current.has(e.pointerId)) return;
    const p = ort(e);
    zeiger.current.set(e.pointerId, p);
    if (g.art === "kneifen") {
      if (zeiger.current.size < 2) return;
      const m = zweiFinger();
      zoome(m.abstand / g.abstand, { x: g.x, y: g.y }, g.von);
      setSicht((v) => (v && mass ? begrenzt({ ...v, x: v.x + m.x - g.x, y: v.y + m.y - g.y }, rahmen, mass, zeichnen) : v));
      return;
    }
    if (g.art === "warten") {
      if (Math.hypot(p.x - g.x, p.y - g.y) < SCHWELLE) return;
      g.art = "schwenken";
      fenster.current?.setPointerCapture?.(e.pointerId);
      beiSchwenk?.();
    }
    if (zeichnen || !passtGanz) setze({ ...g.von, x: g.von.x + p.x - g.x, y: g.von.y + p.y - g.y });
  };
  const hoch = (e: PointerEvent<HTMLDivElement>, abgebrochen: boolean) => {
    const g = geste.current;
    zeiger.current.delete(e.pointerId);
    if (!g) return;
    if (g.art === "fremd") { if (abgebrochen) brichAb?.(); else beende?.(e); }
    if (g.art === "warten" && !abgebrochen) tippe?.(e);
    // Bleibt nach dem Kneifen ein Finger liegen, macht er nichts mehr, bis auch er weg ist.
    if (zeiger.current.size === 0 || g.art !== "kneifen") geste.current = null;
  };

  const ebeneStil: CSSProperties = jetzt
    ? { left: jetzt.x, top: jetzt.y, width: flaeche.breite * jetzt.k, height: flaeche.laenge * jetzt.k, ...ebenenStil?.(jetzt.k) }
    : { left: 0, top: 0, width: "100%", aspectRatio: flaeche.breite / flaeche.laenge };
  return (
    <div className={`${s.leinwand} ${klasse}`} style={stil}>
      <div
        ref={fenster} className={s.sichtfenster} data-rolle="leinwand" data-schwenkbar={zeichnen || !passtGanz ? "ja" : "nein"}
        onPointerDown={runter} onPointerMove={weiter} onPointerUp={(e) => hoch(e, false)} onPointerCancel={(e) => hoch(e, true)}
      >
        <div ref={ebene} className={`${s.flaeche} ${s.ebene} ${ebenenKlasse}`} style={ebeneStil} data-rolle="flaeche">{children}</div>
      </div>
      <div className={s.zoom} role="group" aria-label="Ausschnitt">
        <Button aria-label="Vergrößern" icon={<Icons8Ikone name="plus" />} onClick={() => { zoome(1.4); beiSchwenk?.(); }} />
        <Button aria-label="Verkleinern" icon={<Icons8Ikone name="minus" />} onClick={() => { zoome(1 / 1.4); beiSchwenk?.(); }} />
        <Button onClick={() => { if (mass) setSicht(eingepasst(rahmen, mass, zeichnen ? 48 : 0)); beiSchwenk?.(); }}>Alles zeigen</Button>
      </div>
    </div>
  );
}
