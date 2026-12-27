import type { KeyboardEvent } from "react";
import { GRUNDRISS, mitKasten, type Kasten, type Umriss } from "../_lib/domain/grundriss";
import { fachSchluessel, laufwegFolge, type FachLage } from "../_lib/domain/laufweg";
import s from "./lagekarte.module.css";

/**
 * IDA-441, IDA-484 — DIE LAGEKARTE: die Fächer eines Fachplans als Grundriss von oben, vorn ist
 * rechts. Jedes Fach ist ein Kasten, den die Verwaltung frei zieht (`GrundrissEditor` am Fachplan);
 * ohne gespeicherten Kasten gilt die Vorgabe aus Seite und Reihenfolge (`_lib/domain/grundriss.ts`).
 * Die Zahl im Kasten ist der Schritt im Check, die gestrichelte Linie der Weg dorthin.
 *
 * Kein "use client", kein antd, kein Icon (Fallen 1, 6, 7): Server Components binden sie direkt, die
 * Check-Insel auch — dort mit `aktuell`, `erledigt` und `onWahl`.
 */
export type LagekarteFach = FachLage & { name: string; kasten?: Kasten | null };

const FELD = 10;
export const LAGEKARTE_VIEWBOX = `0 0 ${GRUNDRISS.spalten * FELD} ${GRUNDRISS.zeilen * FELD}`;

/** Die Zeichnung unter den Fächern; der Editor legt sein Raster darüber. */
export function UmrissZeichnung({ umriss }: { umriss: Umriss }) {
  switch (umriss) {
    case "lang":
      return (
        <g aria-hidden="true">
          <rect className={s.aufbau} x={25} y={15} width={200} height={110} rx={6} />
          <path className={s.aufbau} d="M225,30 H272 Q290,32 290,52 V88 Q290,108 272,110 H225 Z" />
          <line className={s.kontur} x1={282} y1={46} x2={282} y2={94} />
        </g>
      );
    case "kurz":
      return (
        <g aria-hidden="true">
          <rect className={s.aufbau} x={55} y={25} width={165} height={90} rx={6} />
          <path className={s.aufbau} d="M220,35 H266 Q284,37 284,55 V85 Q284,103 266,105 H220 Z" />
          <line className={s.kontur} x1={276} y1={50} x2={276} y2={90} />
        </g>
      );
    case "anhaenger":
      return (
        <g aria-hidden="true">
          <rect className={s.aufbau} x={35} y={25} width={190} height={90} rx={4} />
          <path className={s.kontur} d="M225,45 L275,70 L225,95" />
          <circle className={s.aufbau} cx={279} cy={70} r={4} />
        </g>
      );
    case "ohne":
      return null;
  }
}

/** Die Kastenfläche in Einheiten der Zeichnung, mit einem Haar Abstand zum Nachbarn. */
export function kastenRechteck(k: Kasten) {
  return { x: k.x * FELD + 1, y: k.y * FELD + 1, width: k.breite * FELD - 2, height: k.hoehe * FELD - 2 };
}

export function Lagekarte({
  faecher,
  umriss = "lang",
  titel = "Lagekarte",
  legende = true,
  aktuell,
  erledigt,
  onWahl,
}: {
  faecher: readonly LagekarteFach[];
  umriss?: Umriss;
  titel?: string;
  /** Die Namen zu den Zahlen darunter. Im Check steht die Fachliste daneben, dort ohne. */
  legende?: boolean;
  /** Im Check: das offene Fach und die erledigten (Name, wie er an der Einheit steht). */
  aktuell?: string | null;
  erledigt?: ReadonlySet<string>;
  onWahl?: (name: string) => void;
}) {
  const lagen = new Map(faecher.map((f) => [fachSchluessel(f.name), f]));
  const folge = faecher.map((f) => f.name).sort(laufwegFolge(lagen));
  const schritt = new Map(folge.map((name, i) => [name, i + 1]));
  const kaesten = new Map(mitKasten(faecher).map((f) => [f.name, f.kasten]));
  const mitte = (k: Kasten) => `${(k.x + k.breite / 2) * FELD},${(k.y + k.hoehe / 2) * FELD}`;
  const weg = folge.map((n) => kaesten.get(n)).filter((k): k is Kasten => !!k).map(mitte);
  const taste = (e: KeyboardEvent, name: string) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onWahl?.(name);
  };

  return (
    <figure className={s.karte} aria-label={titel} data-rolle="lagekarte">
      <svg className={s.grundriss} viewBox={LAGEKARTE_VIEWBOX} role={onWahl ? "group" : "img"} aria-label={titel}>
        <UmrissZeichnung umriss={umriss} />
        {weg.length > 1 ? <polyline className={s.weg} points={weg.join(" ")} aria-hidden="true" /> : null}
        {folge.map((name) => {
          const k = kaesten.get(name);
          if (!k) return null;
          const r = kastenRechteck(k);
          const stand = aktuell === name ? "aktuell" : erledigt?.has(name) ? "erledigt" : "offen";
          return (
            <g
              key={name}
              className={s.fach}
              data-rolle="lagekarte-fach"
              data-stand={stand}
              {...(onWahl ? {
                role: "button",
                tabIndex: 0,
                "aria-label": `${schritt.get(name)}. ${name}`,
                onClick: () => onWahl(name),
                onKeyDown: (e: KeyboardEvent) => taste(e, name),
              } : {})}
            >
              <title>{`${schritt.get(name)}. ${name}`}</title>
              <rect {...r} rx={2} />
              <text x={r.x + r.width / 2} y={r.y + r.height / 2 + 4} textAnchor="middle">{schritt.get(name)}</text>
            </g>
          );
        })}
      </svg>
      {legende && folge.length > 0 ? (
        <ol className={s.legende}>
          {folge.map((name) => (
            <li key={name}>
              <span className={s.schritt}>{schritt.get(name)}</span>
              <span>{name}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </figure>
  );
}
