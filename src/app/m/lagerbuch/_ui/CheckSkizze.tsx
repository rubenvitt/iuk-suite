import type { KeyboardEvent } from "react";
import { skizzeFuer, type SkizzenFach } from "../_lib/domain/skizze";
import type { Umriss } from "../_lib/domain/grundriss";
import { kastenRechteck, UmrissZeichnung } from "./Lagekarte";
import s from "./lagekarte.module.css";

/**
 * IDA-529 — DIE FAHRZEUGSKIZZE IM CHECK. Ein Tipp auf ein Fach öffnet es. Welches Fach in der
 * Zeichnung bedient und welches als Taste darunter, entscheidet `skizzeFuer`. Ohne Weglinie: die
 * Reihenfolge trägt die Fachliste, quer durchs Fahrzeug war die Linie nur ein Strich.
 */
export function CheckSkizze({
  faecher,
  umriss,
  dran,
  aktuell,
  erledigt,
  onWahl,
}: {
  faecher: readonly SkizzenFach[];
  umriss: Umriss;
  /** Die Fächer dieses Checks; im Kurzcheck sind das nicht alle. */
  dran: ReadonlySet<string>;
  aktuell: string | null;
  erledigt: ReadonlySet<string>;
  onWahl: (name: string) => void;
}) {
  const { kaesten, tasten, ausschnitt: a } = skizzeFuer(faecher, umriss, dran);
  const stand = (name: string) =>
    !dran.has(name) ? "ruht" : aktuell === name ? "aktuell" : erledigt.has(name) ? "erledigt" : "offen";
  // Ein Fach hat genau EINE Bedienung: die Taste, sonst den Kasten.
  const alsTaste = new Set(tasten.flat().map((t) => t.name));
  const taste = (e: KeyboardEvent, name: string) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onWahl(name);
  };

  return (
    <div className={s.skizze} role="group" aria-label="Lagekarte" data-rolle="lagekarte">
      {kaesten.length > 0 || umriss !== "ohne" ? (
        <svg className={s.grundriss} viewBox={`${a.x} ${a.y} ${a.breite} ${a.hoehe}`}>
          <UmrissZeichnung umriss={umriss} />
          {kaesten.map(({ name, kasten, text, schrift }) => {
            const r = kastenRechteck(kasten);
            const bedient = dran.has(name) && !alsTaste.has(name);
            return (
              <g
                key={name}
                className={s.fach}
                data-rolle="lagekarte-fach"
                data-stand={stand(name)}
                {...(bedient ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": name,
                  "aria-current": aktuell === name ? "true" as const : undefined,
                  onClick: () => onWahl(name),
                  onKeyDown: (e: KeyboardEvent) => taste(e, name),
                } : {
                  // Die Taste darunter ist die Bedienung; ein Tipp auf den Kasten geht trotzdem.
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
      ) : null}
      {tasten.length > 0 ? (
        <div className={s.tasten} data-rolle="lagekarte-tasten">
          {tasten.map((zeile) => (
            <div key={zeile[0].name} className={s.tastenZeile}>
              {zeile.map(({ name, text }) => (
                <button
                  key={name}
                  type="button"
                  className={s.taste}
                  aria-label={name}
                  aria-current={aktuell === name ? "true" : undefined}
                  data-rolle="lagekarte-taste"
                  data-stand={stand(name)}
                  onClick={() => onWahl(name)}
                >
                  {text}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
