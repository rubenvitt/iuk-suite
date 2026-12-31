/**
 * WAS „MANGEL MELDEN“ AN AUSRÜSTUNG UND FAHRZEUG GEMEINSAM HAT (IDA-534): Umschalter, Ort und die Liste zum
 * Ankreuzen. Die Ausrüstung liegt im Lagerbuch (`MangelFormular.tsx`), das Fahrzeug in der Fahrzeugverwaltung
 * (`fahrzeuge/_ui/check/MangelMelden.tsx`), auf zwei Hosts. Für die Person am Fahrzeug ist es ein Weg, darum
 * steht hier beides nur einmal. Braucht `.rahmen` als Träger der `--lb-*` (`HelferRahmen.tsx`).
 * Kein `"use client"`: Seite und Client-Inseln benutzen dieselben Teile.
 */
import Link from "next/link";
import s from "./helfer.module.css";
import m from "./mangel.module.css";

/** Einfache Links: das Ziel liegt auf dem anderen Host oder leitet dorthin um (Falle 25). */
export function WoranSegment(p: { aktiv: "fahrzeug"; ausruestung: string } | { aktiv: "ausruestung"; fahrzeug: string }) {
  return (
    <nav className={m.segment} aria-label="Woran?">
      {p.aktiv === "fahrzeug" ? <span aria-current="page">Fahrzeug</span> : <a href={p.fahrzeug} data-rolle="zu-fahrzeug">Fahrzeug</a>}
      {p.aktiv === "ausruestung" ? <span aria-current="page">Ausrüstung</span> : <a href={p.ausruestung} data-rolle="zu-ausruestung">Ausrüstung</a>}
    </nav>
  );
}

export function MangelOrt({ ort, aendern, children }: { ort: string; aendern: string | null; children?: React.ReactNode }) {
  return (
    <div className={s.karte}>
      <div className={s.zeile} style={{ justifyContent: "space-between" }}>
        <div className={s.zeileHaupt}>
          <div className={s.fussnote}>Ort</div>
          <div className={s.zeileName} data-rolle="mangel-ort">{ort}</div>
        </div>
        {aendern && <Link className={`${s.knopf} ${s.knopfGeist}`} href={aendern} data-rolle="mangel-anderer-ort">Ändern</Link>}
      </div>
      {children}
    </div>
  );
}

/** Eine Karte mit Titel und Zeilen zum Ankreuzen; `children` steht unter den Zeilen. */
export function PunktKarte({ titel, punkte, gewaehlt, umschalten, children, ...rest }: {
  titel: string;
  punkte: readonly { schluessel: string; titel: string }[];
  gewaehlt: (schluessel: string) => boolean;
  umschalten: (schluessel: string) => void;
  children?: React.ReactNode;
  "data-kategorie"?: string;
}) {
  return (
    <fieldset className={`${s.karte} ${m.punktKarte}`} data-rolle="punkt-karte" {...rest}>
      <legend className={m.versteckt}>{titel}</legend>
      <div className={`${s.karteTitel} ${m.punktTitel}`} aria-hidden="true">{titel}</div>
      {punkte.map((p) => (
        <label key={p.schluessel} className={`${s.zeile} ${s.zeileWahl}`}>
          <input type="checkbox" className={s.wahlKnopf} data-punkt={p.schluessel} checked={gewaehlt(p.schluessel)} onChange={() => umschalten(p.schluessel)} />
          <span className={s.zeileHaupt}>{p.titel}</span>
        </label>
      ))}
      {children}
    </fieldset>
  );
}
