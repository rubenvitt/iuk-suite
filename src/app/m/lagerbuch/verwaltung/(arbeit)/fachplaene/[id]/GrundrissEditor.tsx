"use client";

import { useRef, useState, useTransition, type KeyboardEvent, type PointerEvent } from "react";
import { Alert, Button, Flex, Segmented } from "antd";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import { faecherOrdnen, grundrissSpeichern } from "../../../../_actions/fachplaene";
import {
  GRUNDRISS, istEigen, kastenKlemmen, mitKasten, rundgang, umrissLabel, UMRISSE, type Kasten, type Umriss,
} from "../../../../_lib/domain/grundriss";
import type { Seite } from "../../../../_lib/domain/laufweg";
import { Ikone } from "../../../../_ui/ikonen";
import { kastenRechteck, LAGEKARTE_VIEWBOX, UmrissZeichnung } from "../../../../_ui/Lagekarte";
import s from "../../../../_ui/lagekarte.module.css";

export type GrundrissFach = {
  id: string; name: string; seite: Seite; reihenfolge: number; kasten: Kasten | null;
};

type Zug = { id: string; art: "ziehen" | "groesse"; sx: number; sy: number; kasten: Kasten };

/**
 * IDA-484 — DIE LAGEKARTE FREI ZIEHEN (Ruben 27.12.2026, Entwurf A). Jedes Fach ist ein Kasten auf
 * dem Raster: ziehen verschiebt ihn, der Griff unten rechts ändert die Größe, mit der Tastatur die
 * Pfeile (mit Umschalt: Größe). Gespeichert wird alles auf einmal (`grundrissSpeichern`).
 *
 * `faecher` kommt in Laufweg-Folge; die Zahl im Kasten ist der Schritt im Check. „Als Rundgang
 * ordnen“ schreibt eine neue Folge aus der Lage (`rundgang`), die der Reihenfolge-Dialog danach
 * weiter ändert.
 */
export function GrundrissEditor({
  fachplanId,
  umriss: start,
  faecher,
}: {
  fachplanId: string;
  umriss: Umriss;
  faecher: GrundrissFach[];
}) {
  const router = useRouter();
  const anfang = () => new Map(mitKasten(faecher).map((f) => [f.id, f.kasten]));
  const [umriss, setUmriss] = useState<Umriss>(start);
  const [kaesten, setKaesten] = useState<Map<string, Kasten>>(anfang);
  const [geaendert, setGeaendert] = useState(false);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();
  const svg = useRef<SVGSVGElement>(null);
  const zug = useRef<Zug | null>(null);

  const setze = (id: string, k: Kasten) => {
    setKaesten((alt) => new Map(alt).set(id, kastenKlemmen(k)));
    setGeaendert(true);
  };
  const punkt = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * GRUNDRISS.spalten, y: ((e.clientY - r.top) / r.height) * GRUNDRISS.zeilen };
  };
  const greife = (e: PointerEvent, id: string, art: Zug["art"]) => {
    e.preventDefault();
    e.stopPropagation();
    setGewaehlt(id);
    svg.current?.setPointerCapture(e.pointerId);
    const p = punkt(e);
    zug.current = { id, art, sx: p.x, sy: p.y, kasten: kaesten.get(id)! };
  };
  const bewege = (e: PointerEvent) => {
    const z = zug.current;
    if (!z) return;
    const p = punkt(e);
    const dx = Math.round(p.x - z.sx);
    const dy = Math.round(p.y - z.sy);
    if (dx === 0 && dy === 0) return;
    const k = z.kasten;
    setze(z.id, z.art === "ziehen"
      ? { ...k, x: k.x + dx, y: k.y + dy }
      : { ...k, breite: Math.min(k.breite + dx, GRUNDRISS.spalten - k.x), hoehe: Math.min(k.hoehe + dy, GRUNDRISS.zeilen - k.y) });
  };
  const taste = (e: KeyboardEvent, id: string) => {
    const r: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = r[e.key];
    if (!d) return;
    e.preventDefault();
    const k = kaesten.get(id)!;
    setze(id, e.shiftKey
      ? { ...k, breite: Math.min(k.breite + d[0], GRUNDRISS.spalten - k.x), hoehe: Math.min(k.hoehe + d[1], GRUNDRISS.zeilen - k.y) }
      : { ...k, x: k.x + d[0], y: k.y + d[1] });
  };

  function speichern(): void {
    setFehler(null);
    starte(async () => {
      const ergebnis = await grundrissSpeichern({
        fachplanId, umriss, kaesten: [...kaesten].map(([id, k]) => ({ id, ...k })),
      });
      if (!ergebnis.ok) {
        setFehler(ergebnis.fehler);
        return;
      }
      setGeaendert(false);
      router.refresh();
    });
  }

  function alsRundgang(): void {
    setFehler(null);
    const ids = rundgang(faecher.map((f) => ({ id: f.id, kasten: kaesten.get(f.id)! }))).map((f) => f.id);
    starte(async () => {
      const ergebnis = await faecherOrdnen({ fachplanId, ids });
      if (!ergebnis.ok) setFehler(ergebnis.fehler);
      else router.refresh();
    });
  }

  const ende = () => { zug.current = null; };
  const mitte = (k: Kasten) => `${(k.x + k.breite / 2) * 10},${(k.y + k.hoehe / 2) * 10}`;

  return (
    <Flex vertical gap={SPACE.md} data-rolle="grundriss-editor">
      <Flex gap={SPACE.sm} wrap align="center" justify="space-between">
        <Segmented<Umriss>
          value={umriss}
          onChange={(u) => { setUmriss(u); setGeaendert(true); }}
          options={[...UMRISSE, ...(istEigen(start) ? [start] : [])].map((u) => ({ value: u, label: umrissLabel(u) }))}
          aria-label="Umriss"
        />
        {faecher.length > 1 ? (
          <Button icon={<Ikone name="auf-ab" groesse={16} />} onClick={alsRundgang} disabled={laeuft || geaendert}>
            Als Rundgang ordnen
          </Button>
        ) : null}
      </Flex>
      <div className={s.karte} style={{ maxInlineSize: 880 }}>
        <svg
          ref={svg}
          className={s.grundriss}
          viewBox={LAGEKARTE_VIEWBOX}
          style={{ touchAction: "none", userSelect: "none" }}
          onPointerMove={bewege}
          onPointerUp={ende}
          onPointerCancel={ende}
          role="group"
          aria-label="Lagekarte bearbeiten"
        >
          <g className={s.raster} aria-hidden="true">
            {Array.from({ length: GRUNDRISS.spalten + 1 }, (_, i) => (
              <line key={`s${i}`} x1={i * 10} y1={0} x2={i * 10} y2={GRUNDRISS.zeilen * 10} />
            ))}
            {Array.from({ length: GRUNDRISS.zeilen + 1 }, (_, i) => (
              <line key={`z${i}`} x1={0} y1={i * 10} x2={GRUNDRISS.spalten * 10} y2={i * 10} />
            ))}
          </g>
          <UmrissZeichnung umriss={umriss} />
          {faecher.length > 1 ? (
            <polyline className={s.weg} points={faecher.map((f) => mitte(kaesten.get(f.id)!)).join(" ")} aria-hidden="true" />
          ) : null}
          {/* Das gewählte Fach liegt obenauf, damit sein Griff auch über einem Nachbarn erreichbar bleibt. */}
          {faecher.map((f, i) => ({ f, i })).sort((a, b) => Number(a.f.id === gewaehlt) - Number(b.f.id === gewaehlt)).map(({ f, i }) => {
            const k = kaesten.get(f.id)!;
            const r = kastenRechteck(k);
            const an = gewaehlt === f.id;
            return (
              <g
                key={f.id}
                className={s.fach}
                data-rolle="grundriss-fach"
                data-gewaehlt={an ? "true" : undefined}
                tabIndex={0}
                role="button"
                aria-label={`${i + 1}. ${f.name}`}
                style={{ cursor: "grab" }}
                onPointerDown={(e) => greife(e, f.id, "ziehen")}
                onKeyDown={(e) => taste(e, f.id)}
                onFocus={() => setGewaehlt(f.id)}
              >
                <title>{`${i + 1}. ${f.name}`}</title>
                <rect {...r} rx={2} />
                <text x={r.x + r.width / 2} y={r.y + r.height / 2 + 4} textAnchor="middle">{i + 1}</text>
                {an ? (
                  <rect
                    className={s.griff}
                    data-rolle="grundriss-griff"
                    x={r.x + r.width - 6}
                    y={r.y + r.height - 6}
                    width={9}
                    height={9}
                    onPointerDown={(e) => greife(e, f.id, "groesse")}
                  />
                ) : null}
              </g>
            );
          })}
        </svg>
        <ol className={s.legende}>
          {faecher.map((f, i) => (
            <li key={f.id}>
              <span className={s.schritt}>{i + 1}</span>
              <span style={gewaehlt === f.id ? { fontWeight: 600 } : undefined}>{f.name}</span>
            </li>
          ))}
        </ol>
      </div>
      <Flex gap={SPACE.sm} wrap align="center">
        <Button type="primary" onClick={speichern} loading={laeuft} disabled={!geaendert} data-rolle="grundriss-speichern">
          Lagekarte speichern
        </Button>
        {geaendert ? (
          <Button
            icon={<Ikone name="zuruecksetzen" groesse={16} />}
            disabled={laeuft}
            onClick={() => { setKaesten(anfang()); setUmriss(start); setGeaendert(false); }}
          >
            Verwerfen
          </Button>
        ) : null}
        {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      </Flex>
    </Flex>
  );
}
