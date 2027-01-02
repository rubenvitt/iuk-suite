/**
 * WIE EIN GRUNDRISS AUSSIEHT (IDA-492): Hallentafel (`Grundriss`), Ansicht mit Zuordnen (`HallenplanAnsicht.tsx`) und
 * Editor (`PlanEditor.tsx`) zeichnen dieselben Teile. Kein `"use client"` und kein antd (Falle 1), damit die
 * Hallentafel ihn auf dem Server rechnet.
 */
import { Fragment, type CSSProperties } from "react";
import Link from "next/link";
import { Statuschip } from "@/core/status/Statuschip";
import { inZeichenfolge, passt, TEIL_WORT, type Flaeche, type Hallenplan, type HallenFahrzeug, type PlanTeil } from "../../_lib/halle/regeln";
import { tuerStellung } from "../../_lib/halle/zeichnen";
import { ANZEIGE_WORT, einsatzAnzeige } from "../../_lib/technik/typen";
import { EinsatzChip, MeldungsPunkte } from "../technik/teile";
import s from "./halle.module.css";

/** So breit bleibt ein Meter mindestens (px); auf dem Telefon rollt der Plan dann waagerecht. */
const PX_JE_METER = 34;

export const flaecheStil = (f: Flaeche): CSSProperties => ({
  "--ratio": f.breite / f.laenge, "--mindest": `${Math.round((f.breite / 100) * PX_JE_METER)}px`,
} as CSSProperties);

export const teilStil = (t: Pick<PlanTeil, "x" | "y" | "breite" | "laenge">, f: Flaeche): CSSProperties => ({
  left: `${(t.x / f.breite) * 100}%`, top: `${(t.y / f.laenge) * 100}%`, width: `${(t.breite / f.breite) * 100}%`, height: `${(t.laenge / f.laenge) * 100}%`,
});

const KLASSE: Record<PlanTeil["art"], string> = {
  halle: s.halle, raum: s.raum, saeule: s.saeule, einrichtung: s.einrichtung, platz: s.platz, fenster: s.fenster, tor: s.tor, tuer: s.tuer,
};
export const teilKlasse = (t: Pick<PlanTeil, "art">): string => `${s.teil} ${KLASSE[t.art]}`;

/** Außenwände aller Hallenteile und Räume, unter den Böden: so verschmelzen aneinanderliegende Teile. */
export function Waende({ plan }: { plan: Pick<Hallenplan, "breite" | "laenge" | "teile"> }) {
  return plan.teile.filter((t) => t.art === "halle" || t.art === "raum").map((t) => <div key={t.id} className={s.wand} style={teilStil(t, plan)} />);
}

/** „0,4 m zu lang“ und „Maße fehlen“ am Platz. */
export function platzHinweise(t: PlanTeil, f: HallenFahrzeug | undefined): string[] {
  if (!f) return [];
  const p = passt(t, f.masse);
  return p.fehlt ? [...p.zuGross, "Maße fehlen"] : p.zuGross;
}

export function ansage(t: PlanTeil, f: HallenFahrzeug | undefined): string {
  const name = t.name || TEIL_WORT[t.art];
  if (t.art !== "platz") return name;
  if (!f) return `${name}, frei`;
  return [name, f.titel, f.aktiv ? ANZEIGE_WORT[einsatzAnzeige(f.einsatz)] : "außer Dienst", ...platzHinweise(t, f)].join(", ");
}

export const platzDaten = (t: PlanTeil, f: HallenFahrzeug | undefined) =>
  t.art === "platz" ? { "data-belegt": f ? "ja" : "nein", "data-einsatz": f?.aktiv ? einsatzAnzeige(f.einsatz) : undefined } : {};

export function FahrzeugStatus({ f }: { f: HallenFahrzeug }) {
  return f.aktiv ? <EinsatzChip einsatz={f.einsatz} className={s.chip} /> : <Statuschip className={s.chip}>außer Dienst</Statuschip>;
}

/** Der Titel bricht zwischen Wörtern um, der Funkkenner („99-64-1“) nie an seinen Strichen. */
function Titel({ text }: { text: string }) {
  return text.split(" ").map((wort, i) => <Fragment key={i}>{i > 0 ? " " : null}{/^[\d-]+$/.test(wort) ? <span className={s.ganz}>{wort}</span> : wort}</Fragment>);
}

/** Was auf einem Teil steht. Türen, Fenster und Säulen tragen keine Schrift, dafür sind sie zu schmal; am Tor läuft sie mit. */
export function TeilInhalt({ t, f, teile, verlinkt = false, hinweise = false, mitMeldungen = false }: {
  t: PlanTeil; f: HallenFahrzeug | undefined; teile: readonly PlanTeil[]; verlinkt?: boolean; hinweise?: boolean; mitMeldungen?: boolean;
}) {
  if (t.art === "tuer") {
    const { seite, anderesEnde } = tuerStellung(t, teile);
    return <span className={s.schwung} data-seite={seite} data-ende={anderesEnde ? "anderes" : undefined} />;
  }
  if (t.art === "tor") return t.name ? <span className={s.torName} data-hoch={t.laenge > t.breite ? "ja" : undefined}>{t.name}</span> : null;
  if ( t.art === "fenster" || t.art === "saeule") return null;
  const warnungen = hinweise ? platzHinweise(t, f) : [];
  const inhalt = (
    <>
      {t.name ? <span className={s.name}>{t.name}</span> : null}
      {f ? (
        <>
          {verlinkt ? <Link href={`/fahrzeug/${f.id}`} className={s.fahrzeug}><Titel text={f.titel} /></Link> : <span className={s.fahrzeug}><Titel text={f.titel} /></span>}
          <FahrzeugStatus f={f} />
          {warnungen.length > 0 ? <span className={s.hinweise} data-rolle="passt-nicht">{warnungen.map((w) => <span key={w}>{w}</span>)}</span> : null}
          {mitMeldungen ? <MeldungsPunkte meldungen={f.meldungen} verlinkt={verlinkt} className={s.punkte} /> : null}
        </>
      ) : t.art === "platz" ? <span className={s.name}>frei</span> : null}
    </>
  );
  return t.art === "platz" ? <span className={s.schrift} data-schrift={t.schrift ?? "auto"}>{inhalt}</span> : inhalt;
}

/** Der Plan auf der Hallentafel; `ohne` sind die Fahrzeuge, die in keiner Halle des Standorts stehen. */
export function Grundriss({ plan, fahrzeuge, ohne }: { plan: Hallenplan; fahrzeuge: readonly HallenFahrzeug[]; ohne: readonly HallenFahrzeug[] }) {
  const je = new Map(fahrzeuge.map((f) => [f.id, f]));
  return (
    <>
      <div className={`${s.rahmen} ${s.aufSchirm}`}>
        <div className={`${s.flaeche} ${s.gross}`} style={flaecheStil(plan)} data-rolle="grundriss">
          <Waende plan={plan} />
          {inZeichenfolge(plan.teile).map((t) => {
            const f = t.fahrzeugId ? je.get(t.fahrzeugId) : undefined;
            return (
              <div key={t.id} role="group" aria-label={ansage(t, f)} className={teilKlasse(t)} style={teilStil(t, plan)} data-teil={t.art} {...platzDaten(t, f)}>
                <TeilInhalt t={t} f={f} teile={plan.teile} mitMeldungen />
              </div>
            );
          })}
        </div>
      </div>
      {ohne.length > 0 ? (
        <section className={s.ohnePlatz} data-rolle="ohne-platz">
          <h2>Ohne Stellplatz</h2>
          <ul>{ohne.map((f) => <li key={f.id}>{f.titel}<FahrzeugStatus f={f} /></li>)}</ul>
        </section>
      ) : null}
    </>
  );
}
