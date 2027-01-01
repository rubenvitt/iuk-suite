"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { Karte } from "../../_lib/lesepfade/karten";
import { falte } from "../../_lib/suche";
import { Suchfeld } from "../Suchfeld";
import { Skizze } from "./Skizze";
import s from "./fachblatt.module.css";

/** Name, Kennung, Art, Vorlage und was zu tun ist („abgelaufen" findet die Fahrzeuge dazu). */
export function karteTrifft(k: Pick<Karte, "name" | "suche">, begriff: string): boolean {
  const woerter = falte(begriff.trim()).split(/\s+/);
  const heu = falte(`${k.name} ${k.suche}`);
  return woerter.every((w) => heu.includes(w));
}

/** Die Übersicht: eine Karte je Fahrzeug, Tasche oder Vorlage, das Dringende oben (IDA-538). */
export function Uebersicht({ karten, suchen, nichts, ausser }: {
  karten: Karte[]; suchen: string; nichts: string;
  /** Überschrift über den stillgelegten. */
  ausser: string;
}) {
  const [suche, setSuche] = useState("");
  const treffer = karten.filter((k) => karteTrifft(k, suche));
  const aktiv = treffer.filter((k) => k.aktiv);
  const aus = treffer.filter((k) => !k.aktiv);
  const reihe = (liste: Karte[]): ReactNode => (
    <div className={s.karten}>
      {liste.map((k) => (
        <Link key={k.id} href={k.href} className={s.karte} data-rolle="karte">
          <Skizze faecher={k.faecher} umriss={k.umriss} titel="" />
          <strong>{k.name}</strong>
          {k.zeilen.map((z) => <span key={z.text} className={z.rot ? s.rot : undefined}>{z.text}</span>)}
        </Link>
      ))}
    </div>
  );
  return (
    <>
      <div className={s.leiste}><Suchfeld wert={suche} onWert={setSuche} platzhalter={suchen} breite={400} /></div>
      {aktiv.length > 0 ? reihe(aktiv) : null}
      {treffer.length === 0 ? <p className={s.ruhe}>{karten.length === 0 ? nichts : "Nichts gefunden"}</p> : null}
      {aus.length > 0 ? <section className={s.abschnitt}><header><h2>{ausser}</h2></header>{reihe(aus)}</section> : null}
    </>
  );
}
