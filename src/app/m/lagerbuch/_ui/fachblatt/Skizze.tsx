"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { GRUNDRISS, kastenKlemmen, type Kasten, type Umriss } from "../../_lib/domain/grundriss";
import { beschrifte } from "../../_lib/domain/skizze";
import { kastenRechteck, KastenText, LAGEKARTE_VIEWBOX, UmrissZeichnung } from "../Lagekarte";
import s from "./fachblatt.module.css";

export type SkizzeFach = { name: string; kasten: Kasten | null; hinweis?: string | null;
  /** In einer Tasche der kurze Name. */
  anzeige?: string;
  /** IDA-540: eine Tasche im Fahrzeug. Gestrichelt, mit ihrem Namen statt einer Nummer. */
  istTasche?: boolean;
};
type Zug = { name: string; groesse: boolean; sx: number; sy: number; von: Kasten };

const TASTEN: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const WARTE_MS = 600;
/** In der Verwaltung ist die Zeichnung doppelt so groß wie im Check, da bleibt auch das lesbar. */
const SCHRIFT_TASCHE = 5;

/**
 * IDA-538 — DER GRUNDRISS ALS BEDIENFLÄCHE. Antippen wählt ein Fach (oder legt das Markierte
 * hinein). Mit `onKasten` lassen sich die Kästen ziehen, unten rechts größer machen und mit den
 * Pfeiltasten verschieben (mit Umschalt: Größe). Ohne `onWahl` ist er nur ein Bild.
 */
export function Skizze({ faecher, umriss, wahl = null, markiert, ziel = false, schatten, sofort = false, onWahl, onKasten, titel = "Grundriss" }: {
  faecher: readonly SkizzeFach[]; umriss: Umriss; wahl?: string | null;
  /** Mehrere auf einmal hervorgehoben, statt `wahl`. */
  markiert?: ReadonlySet<string>;
  /** Ein Antippen legt das Markierte ab. */
  ziel?: boolean;
  /** Liegt nur zum Vergleich darüber: die Fächer, während der Umriss gezeichnet wird. */
  schatten?: readonly Kasten[];
  /** Auch die Pfeiltasten melden sofort; sonst sammelt `WARTE_MS`, weil jede Meldung speichert. */
  sofort?: boolean;
  onWahl?: (name: string) => void;
  onKasten?: (name: string, kasten: Kasten) => void;
  titel?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const zug = useRef<Zug | null>(null);
  const uhr = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [eigen, setEigen] = useState<Map<string, Kasten>>(new Map());
  const [stand, setStand] = useState(faecher);
  // Der neue Stand vom Server löst die gezogenen Kästen ab.
  if (stand !== faecher) {
    setStand(faecher);
    setEigen(new Map());
  }
  useEffect(() => () => { if (uhr.current) clearTimeout(uhr.current); }, []);

  const kasten = (f: SkizzeFach) => eigen.get(f.name) ?? f.kasten;
  const punkt = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * GRUNDRISS.spalten, y: ((e.clientY - r.top) / r.height) * GRUNDRISS.zeilen };
  };
  const geaendert = (k: Kasten, d: [number, number], groesse: boolean): Kasten => kastenKlemmen(groesse
    ? { ...k, breite: Math.min(k.breite + d[0], GRUNDRISS.spalten - k.x), hoehe: Math.min(k.hoehe + d[1], GRUNDRISS.zeilen - k.y) }
    : { ...k, x: k.x + d[0], y: k.y + d[1] });
  const greife = (e: PointerEvent, f: SkizzeFach, groesse: boolean) => {
    const k = kasten(f);
    if (!onKasten || !k) return;
    e.stopPropagation();
    svg.current?.setPointerCapture(e.pointerId);
    const p = punkt(e);
    zug.current = { name: f.name, groesse, sx: p.x, sy: p.y, von: k };
    onWahl?.(f.name);
  };
  const bewege = (e: PointerEvent) => {
    const z = zug.current;
    if (!z) return;
    const p = punkt(e);
    setEigen((alt) => new Map(alt).set(z.name, geaendert(z.von, [Math.round(p.x - z.sx), Math.round(p.y - z.sy)], z.groesse)));
  };
  const lasseLos = () => {
    const z = zug.current;
    zug.current = null;
    const k = z ? eigen.get(z.name) : undefined;
    if (z && k && JSON.stringify(k) !== JSON.stringify(z.von)) onKasten?.(z.name, k);
  };
  const taste = (e: KeyboardEvent, f: SkizzeFach) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onWahl?.(f.name);
      return;
    }
    const d = TASTEN[e.key];
    const k = kasten(f);
    if (!d || !k || !onKasten) return;
    e.preventDefault();
    const neu = geaendert(k, d, e.shiftKey);
    if (sofort) { onKasten(f.name, neu); return; }
    setEigen((alt) => new Map(alt).set(f.name, neu));
    if (uhr.current) clearTimeout(uhr.current);
    uhr.current = setTimeout(() => onKasten(f.name, neu), WARTE_MS);
  };

  const liste = faecher.map((f, i) => ({ f, i, k: kasten(f) }));
  return (
    <svg
      ref={svg} className={s.skizze} viewBox={LAGEKARTE_VIEWBOX} role={onWahl ? "group" : "img"} aria-label={titel}
      data-rolle="skizze" data-ziel={ziel || undefined} data-ordnen={onKasten ? true : undefined}
      onPointerMove={bewege} onPointerUp={lasseLos} onPointerCancel={lasseLos}
    >
      {onKasten ? (
        <g className={s.raster} aria-hidden="true">
          {Array.from({ length: GRUNDRISS.spalten + 1 }, (_, i) => <line key={`s${i}`} x1={i * 10} y1={0} x2={i * 10} y2={GRUNDRISS.zeilen * 10} />)}
          {Array.from({ length: GRUNDRISS.zeilen + 1 }, (_, i) => <line key={`z${i}`} x1={0} y1={i * 10} x2={GRUNDRISS.spalten * 10} y2={i * 10} />)}
        </g>
      ) : null}
      <UmrissZeichnung umriss={umriss} />
      {/* Das gewählte Fach obenauf, damit seine Ecke auch über einem Nachbarn greifbar bleibt. */}
      {liste.sort((a, b) => Number(a.f.name === wahl) - Number(b.f.name === wahl)).map(({ f, i, k }) => {
        if (!k) return null;
        const r = kastenRechteck(k);
        const an = markiert ? markiert.has(f.name) : f.name === wahl;
        const zahl = String(i + 1);
        const schrift = Math.min(13, r.height - 1, (r.width - 1) / (zahl.length * 0.62));
        return (
          <g
            key={f.name} className={s.kasten} data-an={an || undefined} data-tasche={f.istTasche || undefined} data-rot={f.hinweis ? true : undefined}
            {...(onWahl ? {
              role: "button", tabIndex: 0, "aria-label": `${f.istTasche ? "" : `${zahl}, `}${f.anzeige ?? f.name}${f.hinweis ? `, ${f.hinweis}` : ""}`, "aria-pressed": an,
              onClick: () => { if (!onKasten) onWahl(f.name); },
              onKeyDown: (e: KeyboardEvent) => taste(e, f),
              onPointerDown: (e: PointerEvent) => greife(e, f, false),
            } : {})}
          >
            <title>{f.istTasche ? f.name : `${zahl}. ${f.anzeige ?? f.name}`}</title>
            <rect {...r} rx={3} />
            {f.istTasche ? <KastenText rechteck={r} {...beschrifte(f.name, [], k, SCHRIFT_TASCHE)} /> : (
              <text x={r.x + r.width / 2} y={r.y + r.height / 2 + schrift * 0.36} style={{ fontSize: schrift }} textAnchor="middle">{zahl}</text>
            )}
            {onKasten && an ? (
              <circle className={s.ecke} data-rolle="skizze-ecke" cx={r.x + r.width} cy={r.y + r.height} r={5} onPointerDown={(e) => greife(e, f, true)} />
            ) : null}
          </g>
        );
      })}
      {schatten?.map((k, i) => <rect key={i} className={s.schatten} {...kastenRechteck(k)} rx={3} aria-hidden="true" />)}
    </svg>
  );
}
