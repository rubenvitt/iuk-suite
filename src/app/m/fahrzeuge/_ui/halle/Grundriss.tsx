/**
 * DER GRUNDRISS ZUM ANSEHEN (IDA-492): Fahrzeugverwaltung und Hallentafel zeichnen denselben Plan. Kein
 * `"use client"` und kein antd (Falle 1), damit die Hallentafel ihn auf dem Server rechnet. Der Editor
 * (`PlanEditor.tsx`) benutzt `flaecheStil`, `teilStil` und `PlatzInhalt` mit.
 */
import { Fragment, type CSSProperties } from "react";
import Link from "next/link";
import { Statuschip } from "@/core/status/Statuschip";
import { inZeichenfolge, passt, TEIL_WORT, type Flaeche, type Hallenplan, type HallenFahrzeug, type PlanTeil } from "../../_lib/halle/regeln";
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

const KLASSE: Record<PlanTeil["art"], string> = { halle: s.halle, raum: s.raum, tor: s.tor, platz: s.platz };
export const teilKlasse = (t: PlanTeil): string => `${s.teil} ${KLASSE[t.art]}`;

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

function FahrzeugStatus({ f }: { f: HallenFahrzeug }) {
  return f.aktiv ? <EinsatzChip einsatz={f.einsatz} className={s.chip} /> : <Statuschip className={s.chip}>außer Dienst</Statuschip>;
}

/** Der Titel bricht zwischen Wörtern um, der Funkkenner („99-64-1“) nie an seinen Strichen. */
function Titel({ text }: { text: string }) {
  return text.split(" ").map((wort, i) => <Fragment key={i}>{i > 0 ? " " : null}{/^[\d-]+$/.test(wort) ? <span className={s.ganz}>{wort}</span> : wort}</Fragment>);
}

/** Was auf einem Teil steht. Tore tragen keine Schrift, dafür sind sie zu schmal. */
export function TeilInhalt({ t, f, verlinkt = false, hinweise = false, mitMeldungen = false }: {
  t: PlanTeil; f: HallenFahrzeug | undefined; verlinkt?: boolean; hinweise?: boolean; mitMeldungen?: boolean;
}) {
  if (t.art === "tor") return null;
  const warnungen = hinweise ? platzHinweise(t, f) : [];
  return (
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
}

export function Grundriss({ plan, fahrzeuge, verwaltung = false }: { plan: Hallenplan; fahrzeuge: readonly HallenFahrzeug[]; verwaltung?: boolean }) {
  const je = new Map(fahrzeuge.map((f) => [f.id, f]));
  const belegt = new Set(plan.teile.map((t) => t.fahrzeugId));
  const ohne = fahrzeuge.filter((f) => !belegt.has(f.id));
  return (
    <>
      <div className={s.rahmen}>
        <div className={verwaltung ? s.flaeche : `${s.flaeche} ${s.gross}`} style={flaecheStil(plan)} data-rolle="grundriss">
          <Waende plan={plan} />
          {inZeichenfolge(plan.teile).map((t) => {
            const f = t.fahrzeugId ? je.get(t.fahrzeugId) : undefined;
            return (
              <div key={t.id} role="group" aria-label={ansage(t, f)} className={teilKlasse(t)} style={teilStil(t, plan)} data-teil={t.art} {...platzDaten(t, f)}>
                <TeilInhalt t={t} f={f} verlinkt={verwaltung} hinweise={verwaltung} mitMeldungen />
              </div>
            );
          })}
        </div>
      </div>
      {ohne.length > 0 ? (
        <section className={verwaltung ? s.ohnePlatz : `${s.ohnePlatz} ${s.ohnePlatzGross}`} data-rolle="ohne-platz">
          <h2>Ohne Stellplatz</h2>
          <ul>
            {ohne.map((f) => <li key={f.id}>{verwaltung ? <Link href={`/fahrzeug/${f.id}`}>{f.titel}</Link> : f.titel}<FahrzeugStatus f={f} /></li>)}
          </ul>
        </section>
      ) : null}
    </>
  );
}
