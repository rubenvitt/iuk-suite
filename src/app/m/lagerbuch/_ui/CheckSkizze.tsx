import type { KeyboardEvent } from "react";
import { skizzeFuer, type SkizzenFach } from "../_lib/domain/skizze";
import type { Umriss } from "../_lib/domain/grundriss";
import { kastenRechteck, UmrissZeichnung } from "./Lagekarte";
import s from "./lagekarte.module.css";

/**
 * IDA-529 — DIE FAHRZEUGSKIZZE IM CHECK. Ein Tipp auf ein Fach öffnet es. Welches Fach in der
 * Zeichnung bedient, entscheidet `skizzeFuer`; bedient dort keines, entfällt sie, denn die Fachliste
 * steht gleich darunter. Ohne Weglinie: die Reihenfolge trägt die Liste.
 */
export function CheckSkizze({
  faecher,
  umriss,
  dran,
  aktuell,
  erledigt,
  taschen,
  titel = "Lagekarte",
  rolle = "lagekarte",
  onWahl,
}: {
  faecher: readonly SkizzenFach[];
  umriss: Umriss;
  /** Die Fächer dieses Checks; im Kurzcheck sind das nicht alle. */
  dran: ReadonlySet<string>;
  aktuell: string | null;
  erledigt: ReadonlySet<string>;
  /** IDA-540: diese Kästen sind Taschen, sie stehen gestrichelt; ein Tipp öffnet ihren Abschnitt. */
  taschen?: ReadonlySet<string>;
  titel?: string;
  rolle?: string;
  onWahl: (name: string) => void;
}) {
  const { kaesten, ausschnitt: a } = skizzeFuer(faecher, umriss, dran);
  const stand = (name: string) =>
    !dran.has(name) ? "ruht" : aktuell === name ? "aktuell" : erledigt.has(name) ? "erledigt" : "offen";
  if (!kaesten.some((k) => k.bedient)) return null;
  const taste = (e: KeyboardEvent, name: string) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onWahl(name);
  };

  return (
    <div className={s.skizze} role="group" aria-label={titel} data-rolle={rolle}>
      <svg className={s.grundriss} viewBox={`${a.x} ${a.y} ${a.breite} ${a.hoehe}`}>
        <UmrissZeichnung umriss={umriss} />
        {kaesten.map(({ name, anzeige, kasten, text, schrift, bedient }) => {
          const r = kastenRechteck(kasten);
          return (
            <g
              key={name}
              className={s.fach}
              data-rolle="lagekarte-fach"
              data-stand={stand(name)}
              data-tasche={taschen?.has(name) || undefined}
              {...(bedient ? {
                role: "button",
                tabIndex: 0,
                "aria-label": anzeige,
                "aria-current": aktuell === name ? "true" as const : undefined,
                onClick: () => onWahl(name),
                onKeyDown: (e: KeyboardEvent) => taste(e, name),
              } : {
                // Die Fachliste darunter ist die Bedienung; ein Tipp auf den Kasten geht trotzdem.
                "aria-hidden": true,
                onClick: dran.has(name) ? () => onWahl(name) : undefined,
              })}
            >
              <rect {...r} rx={3} />
              {text !== null ? (
                <text
                  x={r.x + r.width / 2}
                  y={r.y + r.height / 2 + schrift * 0.36}
                  style={{ fontSize: schrift }}
                  textAnchor="middle"
                >
                  {text}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
