import { flaecheVon, GRUNDRISS, istEigen, mitKasten, teileVon, teilRechteck, type Kasten, type Umriss } from "../_lib/domain/grundriss";
import { fachSchluessel, laufwegFolge, type FachLage } from "../_lib/domain/laufweg";
import { ZEILE, type Beschriftung } from "../_lib/domain/skizze";
import s from "./lagekarte.module.css";

/**
 * IDA-441, IDA-484 — DIE LAGEKARTE: die Fächer eines Fachplans als Grundriss von oben, vorn ist
 * rechts. Jedes Fach ist ein Kasten, den die Verwaltung frei zieht (`GrundrissEditor` am Fachplan);
 * ohne gespeicherten Kasten gilt die Vorgabe aus Seite und Reihenfolge (`_lib/domain/grundriss.ts`).
 * Die Zahl im Kasten ist der Schritt im Check, die gestrichelte Linie der Weg dorthin.
 *
 * Kein "use client", kein antd, kein Icon (Fallen 1, 6, 7): Server Components binden sie direkt. Der
 * Check zeichnet seit IDA-529 seine eigene, bedienbare Skizze (`CheckSkizze.tsx`).
 */
export type LagekarteFach = FachLage & { name: string; kasten?: Kasten | null };

const FELD = 10;
export const LAGEKARTE_VIEWBOX = `0 0 ${GRUNDRISS.spalten * FELD} ${GRUNDRISS.zeilen * FELD}`;

/** Die Zeichnung unter den Fächern; der Editor legt sein Raster darüber. */
export function UmrissZeichnung({ umriss }: { umriss: Umriss }) {
  if (istEigen(umriss)) {
    return (
      <g aria-hidden="true">
        {teileVon(umriss).map(teilRechteck).map((r, i) => <rect key={i} className={s.aufbau} x={r.x} y={r.y} width={r.breite} height={r.hoehe} rx={6} />)}
      </g>
    );
  }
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
    // Derselbe Kasten wie beim langen Fahrzeug, damit die Fächer beim Wechsel sitzen; vorn der Haken.
    case "abrollbehaelter":
      return (
        <g aria-hidden="true">
          <path className={s.kontur} d="M225,58 H235 V82 H225" />
          <rect className={s.aufbau} x={25} y={15} width={200} height={110} rx={3} />
        </g>
      );
    // IDA-540: die Taschen von vorn, auf demselben Raster.
    case "rucksack":
      return (
        <g aria-hidden="true">
          <path className={s.kontur} d="M132,14 V9 Q132,4 138,4 H162 Q168,4 168,9 V14" />
          <rect className={s.aufbau} x={24} y={54} width={52} height={62} rx={10} />
          <rect className={s.aufbau} x={224} y={54} width={52} height={62} rx={10} />
          <path className={s.aufbau} d="M72,38 Q72,14 96,14 H204 Q228,14 228,38 V106 Q228,118 216,118 H84 Q72,118 72,106 Z" />
        </g>
      );
    // Aufgeklappt: links die Innenseite des Deckels, rechts das Hauptfach, außen die Seitentaschen.
    case "rucksack-offen":
      return (
        <g aria-hidden="true">
          <path className={s.kontur} d="M178,14 V9 Q178,4 184,4 H211 Q217,4 217,9 V14" />
          <rect className={s.aufbau} x={5} y={34} width={50} height={82} rx={8} />
          <rect className={s.aufbau} x={245} y={34} width={50} height={82} rx={8} />
          <path className={s.aufbau} d="M150,14 H72 Q55,14 55,31 V107 Q55,124 72,124 H150 Z" />
          <path className={s.aufbau} d="M150,14 H228 Q245,14 245,31 V107 Q245,124 228,124 H150 Z" />
        </g>
      );
    case "tasche":
      return (
        <g aria-hidden="true">
          <path className={s.kontur} d="M74,42 Q74,6 115,6 T156,42" />
          <rect className={s.aufbau} x={190} y={44} width={96} height={72} rx={10} />
          <rect className={s.aufbau} x={30} y={40} width={166} height={78} rx={12} />
        </g>
      );
    // Ein Rechteck mit Trageband, keine Außentaschen (Intubationstasche).
    case "tragetasche":
      return (
        <g aria-hidden="true">
          <path className={s.kontur} d="M85,26 C105,-3 195,-3 215,26" />
          <rect className={s.aufbau} x={40} y={26} width={220} height={98} rx={10} />
        </g>
      );
    case "koffer":
      return (
        <g aria-hidden="true">
          <path className={s.kontur} d="M122,16 V9 Q122,4 127,4 H173 Q178,4 178,9 V16" />
          <rect className={s.aufbau} x={30} y={16} width={240} height={102} rx={6} />
          <line className={s.kontur} x1={30} y1={45} x2={270} y2={45} />
        </g>
      );
    case "ohne":
      return null;
  }
}

/** IDA-540: nur der Umriss, klein, neben dem Namen eines Orts. Ohne Zeichnung bleibt der Platz leer. */
export function KleinerUmriss({ umriss, className }: { umriss: Umriss; className?: string }) {
  const f = flaecheVon(umriss);
  if (!f) return <span className={className} />;
  return (
    <svg className={className} viewBox={`${f.x - 3} ${f.y - 3} ${f.breite + 6} ${f.hoehe + 6}`} aria-hidden="true">
      <UmrissZeichnung umriss={umriss} />
    </svg>
  );
}

/** Die Kastenfläche in Einheiten der Zeichnung, mit einem Haar Abstand zum Nachbarn. */
export function kastenRechteck(k: Kasten) {
  return { x: k.x * FELD + 1, y: k.y * FELD + 1, width: k.breite * FELD - 2, height: k.hoehe * FELD - 2 };
}

/** Die Beschriftung eines Kastens, mittig, auch umbrochen oder hochkant (`beschrifte`). */
export function KastenText({ rechteck: r, zeilen, schrift, hochkant }: Beschriftung & { rechteck: ReturnType<typeof kastenRechteck> }) {
  const [mx, my] = [r.x + r.width / 2, r.y + r.height / 2];
  return (
    <text style={{ fontSize: schrift }} textAnchor="middle" transform={hochkant ? `rotate(-90 ${mx} ${my})` : undefined}>
      {zeilen.map((z, i) => (
        <tspan key={i} x={mx} y={my + schrift * (0.36 + (i - (zeilen.length - 1) / 2) * ZEILE)}>{z}</tspan>
      ))}
    </text>
  );
}

export function Lagekarte({
  faecher,
  umriss = "lang",
  titel = "Lagekarte",
  legende = true,
}: {
  faecher: readonly LagekarteFach[];
  umriss?: Umriss;
  titel?: string;
  /** Die Namen zu den Zahlen darunter. */
  legende?: boolean;
}) {
  const lagen = new Map(faecher.map((f) => [fachSchluessel(f.name), f]));
  const folge = faecher.map((f) => f.name).sort(laufwegFolge(lagen));
  const schritt = new Map(folge.map((name, i) => [name, i + 1]));
  const kaesten = new Map(mitKasten(faecher).map((f) => [f.name, f.kasten]));
  const mitte = (k: Kasten) => `${(k.x + k.breite / 2) * FELD},${(k.y + k.hoehe / 2) * FELD}`;
  const weg = folge.map((n) => kaesten.get(n)).filter((k): k is Kasten => !!k).map(mitte);

  return (
    <figure className={s.karte} aria-label={titel} data-rolle="lagekarte">
      <svg className={s.grundriss} viewBox={LAGEKARTE_VIEWBOX} role="img" aria-label={titel}>
        <UmrissZeichnung umriss={umriss} />
        {weg.length > 1 ? <polyline className={s.weg} points={weg.join(" ")} aria-hidden="true" /> : null}
        {folge.map((name) => {
          const k = kaesten.get(name);
          if (!k) return null;
          const r = kastenRechteck(k);
          const zahl = String(schritt.get(name));
          const schrift = Math.min(11, r.height - 1, (r.width - 1) / (zahl.length * 0.62));
          return (
            <g key={name} className={s.fach} data-rolle="lagekarte-fach">
              <title>{`${schritt.get(name)}. ${name}`}</title>
              <rect {...r} rx={2} />
              <text x={r.x + r.width / 2} y={r.y + r.height / 2 + schrift * 0.36} style={{ fontSize: schrift }} textAnchor="middle">
                {zahl}
              </text>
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
