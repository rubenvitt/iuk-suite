"use client";

import { useState, type ReactNode } from "react";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { LagerId } from "../../_lib/konstanten";
import type { AblaufZeile } from "../../_lib/lesepfade/ablauf";
import s from "../../_ui/fachblatt/fachblatt.module.css";
import { Nichts, Zeile } from "../../_ui/fachblatt/Liste";
import { useTat } from "../../_ui/useTat";
import { BestellZeilen, type BestellAnzeigeZeile } from "./bestellung/BestellListe";
import { DingZeilen, type DingZeile } from "./geraete/DingListe";
import { MaengelZeilen, type MangelKarte } from "./maengel/MaengelListe";
import { AblaufZeilen } from "./verfall/AblaufListe";

/** Eine Zeile, die nur zu ihrer Seite führt. */
export type Verweis = { id: string; name: string; neben: string; href: string };
type JeLager<Z> = { lagerId: LagerId; zeilen: Z[] }[];

export type HeuteDaten = {
  abgelaufen: JeLager<AblaufZeile>;
  sauerstoff: DingZeile[];
  geraete: DingZeile[];
  auffuellen: Verweis[];
  bestellen: JeLager<BestellAnzeigeZeile>;
  maengel: MangelKarte[];
  checks: Verweis[];
  ohneFach: Verweis[];
  baldDinge: DingZeile[];
  baldAblauf: JeLager<AblaufZeile>;
};

const anzahl = <Z,>(je: JeLager<Z>) => je.reduce((n, l) => n + l.zeilen.length, 0);

/** Was heute zu tun ist, als Stapel: eine Zahl je Aufgabe, ein Tipp klappt die Zeilen auf. */
export function HeuteStapel({ daten: d }: { daten: HeuteDaten }) {
  const tat = useTat();
  const verweise = (liste: Verweis[]) => liste.map((z) => <Zeile key={z.id} id={z.id} name={z.name} neben={z.neben} href={z.href} />);
  const ablauf = (je: JeLager<AblaufZeile>) => je.map((l) => <AblaufZeilen key={l.lagerId} zeilen={l.zeilen} lagerId={l.lagerId} tat={tat} />);
  const stapel: { id: string; zahl: number; eins: string; viele: string; rot?: boolean; inhalt: ReactNode }[] = [
    { id: "abgelaufen", zahl: anzahl(d.abgelaufen), eins: "abgelaufen", viele: "abgelaufen", rot: true, inhalt: ablauf(d.abgelaufen) },
    { id: "sauerstoff", zahl: d.sauerstoff.length, eins: "Sauerstoffflasche wechseln", viele: "Sauerstoffflaschen wechseln", rot: true, inhalt: <DingZeilen zeilen={d.sauerstoff} /> },
    { id: "geraete", zahl: d.geraete.length, eins: "Gerät überfällig", viele: "Geräte überfällig", rot: true, inhalt: <DingZeilen zeilen={d.geraete} /> },
    { id: "auffuellen", zahl: d.auffuellen.length, eins: "Fahrzeug oder Tasche auffüllen", viele: "Fahrzeuge und Taschen auffüllen", rot: true, inhalt: verweise(d.auffuellen) },
    { id: "maengel", zahl: d.maengel.length, eins: "Mangel offen", viele: "Mängel offen", rot: true, inhalt: <MaengelZeilen zeilen={d.maengel} tat={tat} /> },
    {
      id: "bestellen", zahl: anzahl(d.bestellen), eins: "Artikel bestellen", viele: "Artikel bestellen",
      inhalt: d.bestellen.map((l) => <BestellZeilen key={l.lagerId} zeilen={l.zeilen} lagerId={l.lagerId} tat={tat} />),
    },
    { id: "checks", zahl: d.checks.length, eins: "Check mit Befund", viele: "Checks mit Befund", inhalt: verweise(d.checks) },
    { id: "ohne-fach", zahl: d.ohneFach.length, eins: "Einheit mit Geräten ohne Fach", viele: "Einheiten mit Geräten ohne Fach", inhalt: verweise(d.ohneFach) },
    {
      id: "bald", zahl: d.baldDinge.length + anzahl(d.baldAblauf), eins: "bald fällig", viele: "bald fällig",
      inhalt: <><DingZeilen zeilen={d.baldDinge} />{ablauf(d.baldAblauf)}</>,
    },
  ];
  const da = stapel.filter((x) => x.zahl > 0);
  const [auf, setAuf] = useState<string | null>(da[0]?.id ?? null);
  return (
    <>
      {da.length === 0 ? <Nichts>Nichts offen</Nichts> : (
        <div className={s.stapel}>
          {da.map((x) => (
            <section key={x.id} data-rolle={`heute-${x.id}`}>
              <h2>
                <button type="button" aria-expanded={auf === x.id} onClick={() => setAuf(auf === x.id ? null : x.id)}>
                  <b className={x.rot ? s.rot : undefined}>{x.zahl}</b>
                  <span>{x.zahl === 1 ? x.eins : x.viele}</span>
                  <Icons8Ikone name={auf === x.id ? "chevron-up" : "chevron-down"} groesse={20} />
                </button>
              </h2>
              {auf === x.id ? <div className={s.liste}>{x.inhalt}</div> : null}
            </section>
          ))}
        </div>
      )}
      {tat.leiste}
    </>
  );
}
