"use client";

import Link from "next/link";
import { Children, useState, type ReactNode } from "react";
import { Button } from "antd";
import { Ikone } from "../ikonen";
import s from "./fachblatt.module.css";

/**
 * IDA-538 — DIE EINE LISTE DER VERWALTUNG: links der Name und eine Zeile dazu, rechts die Zahl, um die
 * es geht, dahinter höchstens ein Knopf. Keine Spalten, keine Plaketten; rot ist nur, was fehlt oder
 * abgelaufen ist, und es steht immer auch als Wort da.
 */
export type ZeileProps = {
  id?: string;
  name: ReactNode;
  neben?: ReactNode;
  /** Eine zweite Nebenzeile, die etwas verlangt. */
  offen?: ReactNode;
  offenRot?: boolean;
  wert?: ReactNode;
  klein?: ReactNode;
  rot?: boolean;
  kleinRot?: boolean;
  href?: string;
  onOeffnen?: () => void;
  /** Gesetzt: die Zeile ist ein Haken. */
  an?: boolean;
  onAn?: () => void;
  vor?: ReactNode;
  /** Nur Zeichenknöpfe: sie bleiben auch am Telefon neben dem Namen. */
  eng?: boolean;
  children?: ReactNode;
};

export function Zeile({ id, name, neben, offen, offenRot, wert, klein, rot, kleinRot, href, onOeffnen, an, onAn, vor, eng, children }: ZeileProps) {
  const haupt = (
    <>
      <strong>{name}</strong>
      {neben ? <span>{neben}</span> : null}
      {offen ? <span className={offenRot ? s.rot : s.fest}>{offen}</span> : null}
    </>
  );
  const rechts = wert === undefined && klein === undefined ? null : (
    <span className={s.wert}>
      {wert === undefined ? null : <strong className={rot ? s.rot : undefined}>{wert}</strong>}
      {klein ? <span className={kleinRot ? s.rot : undefined}>{klein}</span> : null}
    </span>
  );
  if (an !== undefined) {
    return (
      <button type="button" className={s.zeile} role="checkbox" aria-checked={an} data-zeile={id} onClick={onAn}>
        <span className={s.hak}>{an ? <Ikone name="haken" groesse={16} /> : null}</span>
        <span className={s.haupt}>{haupt}</span>
        {rechts}
      </button>
    );
  }
  return (
    <div className={href || onOeffnen ? `${s.zeile} ${s.ganz}` : s.zeile} data-zeile={id}>
      {vor}
      {href ? <Link href={href} className={s.haupt}>{haupt}</Link>
        : onOeffnen ? <button type="button" className={s.haupt} onClick={onOeffnen}>{haupt}</button>
          : <span className={s.haupt}>{haupt}</span>}
      {rechts}
      {href || onOeffnen ? <span className={s.weiter}><Ikone name="chevron-rechts" groesse={16} /></span> : null}
      {Children.toArray(children).length > 0 ? <span className={s.tat} data-eng={eng || undefined}>{children}</span> : null}
    </div>
  );
}

export function Gruppe({ titel, tat, children }: { titel?: string; tat?: ReactNode; children: ReactNode }) {
  return (
    <section className={s.gruppe} aria-label={titel}>
      {titel || tat ? <header>{titel ? <h2>{titel}</h2> : <span />}{tat}</header> : null}
      <div className={`${s.liste} ${s.flaeche}`}>{children}</div>
    </section>
  );
}

/** Auswahlreihen und Suche über einer Liste. */
export const Wahlen = ({ children }: { children: ReactNode }) => <div className={s.wahlen}>{children}</div>;
/** Suche links, Knöpfe rechts; am Telefon untereinander. */
export const Leiste = ({ children }: { children: ReactNode }) => <div className={s.zeug}>{children}</div>;
export const Taten = ({ children }: { children: ReactNode }) => <div className={s.taten}>{children}</div>;
export const Nichts = ({ children }: { children: ReactNode }) => <p className={s.ruhe}>{children}</p>;


/** Ein Abschnitt mit einem Formular oder einer Wahl statt einer Liste. */
export function Abschnitt({ titel, children, rolle }: { titel?: string; children: ReactNode; rolle?: string }) {
  return (
    <section className={s.gruppe} aria-label={titel} data-rolle={rolle}>
      {titel ? <header><h2>{titel}</h2></header> : null}
      <div className={`${s.flaeche} ${s.formular}`}>{children}</div>
    </section>
  );
}

/** Lange Verläufe: erst ein Stück, auf Wunsch mehr. */
export function Stueckweise<T>({ zeilen, stueck = 25, children }: { zeilen: readonly T[]; stueck?: number; children: (zeile: T) => ReactNode }) {
  const [anzahl, setAnzahl] = useState(stueck);
  return (
    <>
      {zeilen.slice(0, anzahl).map(children)}
      {zeilen.length > anzahl ? <div className={s.mehr}><Button onClick={() => setAnzahl(anzahl + stueck * 2)}>Ältere anzeigen</Button></div> : null}
    </>
  );
}
