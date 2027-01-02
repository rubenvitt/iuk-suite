"use client";

import type { ReactNode } from "react";
import { Button } from "antd";
import { Ikone } from "../ikonen";
import type { DingArt } from "../../_lib/schreibpfade/fachinhalt";
import s from "./fachblatt.module.css";

export type Teil = { art: DingArt; id: string; name: string; neben: string | null };
export const teilKennung = (t: { art: string; id: string }) => `${t.art}:${t.id}`;

/** Mehrere auf einmal: markieren, Fach antippen, fertig. Für „Ohne Fach" und fürs Umräumen eines Fachs. */
export function Umlegen({ teile, wahl, onWahl, ziele, onZiel, frage, dazu }: {
  teile: readonly (Omit<Teil, "art"> & { art: string })[]; wahl: ReadonlySet<string>; onWahl: (w: Set<string>) => void;
  /** `text`: wie das Fach hier heißt („Deckelfach“), sonst sein Name. */
  ziele: readonly { name: string | null; nr: number | null; text?: string }[];
  onZiel: (fach: string | null) => void;
  /** Die Überschrift über den Zielen, wenn sie keine Fächer sind. */
  frage?: string;
  /** Ein weiteres Ziel hinter den übrigen. */
  dazu?: ReactNode;
}) {
  const alle = wahl.size === teile.length;
  return (
    <>
      {teile.length > 1 ? (
        <div className={s.alle}>
          <Button onClick={() => onWahl(alle ? new Set() : new Set(teile.map(teilKennung)))}>{alle ? "Keine" : "Alle"}</Button>
        </div>
      ) : null}
      <div className={s.liste}>
        {teile.map((t) => {
          const an = wahl.has(teilKennung(t));
          return (
            <button
              key={teilKennung(t)} type="button" className={s.zeile} role="checkbox" aria-checked={an}
              onClick={() => { const w = new Set(wahl); if (!w.delete(teilKennung(t))) w.add(teilKennung(t)); onWahl(w); }}
            >
              <span className={s.hak}>{an ? <Ikone name="haken" groesse={16} /> : null}</span>
              <span className={s.haupt}><strong>{t.name}</strong></span>
              {t.neben ? <small>{t.neben}</small> : null}
            </button>
          );
        })}
      </div>
      <div className={s.wohin}>
        <h3>{frage ?? (wahl.size > 1 ? `${wahl.size} in welches Fach?` : "In welches Fach?")}</h3>
        <div className={s.wahl}>
          {ziele.map((z) => (
            <button key={z.name ?? ""} type="button" disabled={wahl.size === 0} onClick={() => onZiel(z.name)}>
              {z.nr === null ? null : <span className={s.nr}>{z.nr}</span>}<span>{z.text ?? z.name ?? "Ohne Fach"}</span>
            </button>
          ))}
          {dazu}
        </div>
      </div>
    </>
  );
}
