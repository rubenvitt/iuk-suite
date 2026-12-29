"use client";

import { useOptimistic, useRef, useState } from "react";
import Link from "next/link";
import { Button, Popover, Select } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { stellplatzSetzenAction } from "../../_actions/technik";
import { auswahlgruppen, inZeichenfolge, passt, stelleAb, type Hallenplan, type HallenFahrzeug, type PlanTeil } from "../../_lib/halle/regeln";
import { useAktion } from "../akte/useAktion";
import { MeldungsPunkte } from "../technik/teile";
import { ansage, FahrzeugStatus, platzDaten, platzHinweise, teilKlasse, teilStil, TeilInhalt, Waende } from "./Grundriss";
import { Leinwand } from "./Leinwand";
import { useFahrzeugZug } from "./useFahrzeugZug";
import s from "./halle.module.css";

const LISTE = "liste";
interface Wechsel { planId: string | null; platzId: string | null; fahrzeugId: string }

const wende = (plaene: Hallenplan[], w: Wechsel): Hallenplan[] =>
  plaene.map((p) => ({ ...p, teile: stelleAb(p.teile, p.id === w.planId ? w.platzId ?? "" : "", w.fahrzeugId) }));

/**
 * DER HALLENPLAN ZUM ANSEHEN UND ZUORDNEN (IDA-497). Mit Verwaltungsrecht zieht man ein Fahrzeug aus der Liste oder
 * von Platz zu Platz; ohne Ziehen geht es genauso: Fahrzeug antippen, dann den Platz, oder den Platz antippen und
 * dort wählen. Während ein Fahrzeug unterwegs ist, zeigt jeder Platz, ob es passt. Gespeichert wird sofort.
 */
export function HallenplanAnsicht({ plaene: vomServer, planId, fahrzeuge, darfVerwalten }: { plaene: Hallenplan[]; planId: string; fahrzeuge: HallenFahrzeug[]; darfVerwalten: boolean }) {
  const bereich = useRef<HTMLDivElement>(null);
  const { fuehreAus } = useAktion();
  const [plaene, merke] = useOptimistic(vomServer, wende);
  const [inHand, setInHand] = useState<string | null>(null);
  const [offen, setOffen] = useState<string | null>(null);
  const plan = plaene.find((p) => p.id === planId)!;
  const je = new Map(fahrzeuge.map((f) => [f.id, f]));

  const stelle = (fahrzeugId: string, platzId: string | null) => {
    const f = je.get(fahrzeugId);
    const platz = plan.teile.find((t) => t.id === platzId);
    setInHand(null);
    setOffen(null);
    if (!f || platz?.fahrzeugId === fahrzeugId) return;
    if (!platz && !plaene.some((p) => p.teile.some((t) => t.fahrzeugId === fahrzeugId))) return;
    const vorher = platz?.fahrzeugId ? je.get(platz.fahrzeugId) : undefined;
    fuehreAus(() => {
      merke({ planId: platz ? plan.id : null, platzId: platz?.id ?? null, fahrzeugId });
      return stellplatzSetzenAction(fahrzeugId, platz ? { planId: plan.id, platzId: platz.id } : null);
    }, platz ? `${f.titel} steht auf ${platz.name || "dem Stellplatz"}.${vorher ? ` ${vorher.titel} hat jetzt keinen Stellplatz.` : ""}` : `${f.titel} hat keinen Stellplatz mehr.`);
  };
  const { zug, greife } = useFahrzeugZug(bereich, (id, ziel) => stelle(id, ziel === LISTE ? null : ziel));
  const unterwegs = je.get(zug?.fahrzeugId ?? inHand ?? "");

  const wo = new Map(plaene.flatMap((p) => p.teile.flatMap((t) => (t.fahrzeugId ? [[t.fahrzeugId, p] as const] : []))));
  const gruppen = [
    { titel: "Ohne Stellplatz", fahrzeuge: fahrzeuge.filter((f) => !wo.has(f.id)) },
    ...plaene.filter((p) => p.id !== plan.id).map((p) => ({ titel: p.name, fahrzeuge: fahrzeuge.filter((f) => wo.get(f.id)?.id === p.id) })),
  ].filter((g, i) => (i === 0 && darfVerwalten) || g.fahrzeuge.length > 0);

  const platzInhalt = (t: PlanTeil, f: HallenFahrzeug | undefined) => {
    if (!unterwegs || unterwegs.id === f?.id) return <TeilInhalt t={t} f={f} teile={plan.teile} hinweise mitMeldungen verlinkt={!darfVerwalten} />;
    const p = passt(t, unterwegs.masse);
    return (
      <>
        {t.name ? <span className={s.name}>{t.name}</span> : null}
        <span className={s.urteil}>{p.zuGross.length > 0 ? p.zuGross.map((w) => <span key={w}>{w}</span>) : p.fehlt ? "Maße fehlen" : "passt"}</span>
        {f ? <span className={s.name}>{f.titel}</span> : null}
      </>
    );
  };
  const urteil = (t: PlanTeil) => {
    if (!unterwegs) return undefined;
    const p = passt(t, unterwegs.masse);
    return p.zuGross.length > 0 ? "nein" : p.fehlt ? "offen" : "ja";
  };

  return (
    <div ref={bereich} className={s.ansicht} data-ziehen={zug ? "ja" : undefined} onKeyDown={(e) => { if (e.key === "Escape") setInHand(null); }}>
      {gruppen.length > 0 ? (
        <section className={s.liste} data-ablage={darfVerwalten ? LISTE : undefined} data-ueber={zug?.ueber === LISTE ? "ja" : undefined} data-rolle="ohne-platz" aria-label="Fahrzeuge">
          {gruppen.map((g) => (
            <div key={g.titel} className={s.listengruppe}>
              <h2>{g.titel}</h2>
              {g.fahrzeuge.length === 0 ? <p className={s.keine}>Alle Fahrzeuge haben einen Platz.</p> : (
                <ul>
                  {g.fahrzeuge.map((f) => (
                    <li key={f.id}>
                      {darfVerwalten ? (
                        <button
                          type="button" className={s.karte} aria-pressed={inHand === f.id} data-fahrzeug={f.id} data-weg={zug?.fahrzeugId === f.id ? "ja" : undefined}
                          onPointerDown={(e) => greife(e, f.id)} onClick={() => { setOffen(null); setInHand((alt) => (alt === f.id ? null : f.id)); }}
                        >
                          <span className={s.kartenTitel}>{f.titel}</span><FahrzeugStatus f={f} />
                        </button>
                      ) : <Link href={`/fahrzeug/${f.id}`} className={s.karte}><span className={s.kartenTitel}>{f.titel}</span><FahrzeugStatus f={f} /></Link>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      ) : null}

      <div className={s.planSpalte}>
        {inHand && unterwegs && !zug ? (
          <p className={s.inHand} role="status"><span><strong>{unterwegs.titel}</strong> auf welchen Platz?</span><Button onClick={() => setInHand(null)}>Abbrechen</Button></p>
        ) : null}
        <Leinwand flaeche={plan} rahmen={{ x: 0, y: 0, breite: plan.breite, laenge: plan.laenge }} gesperrt={zug !== null} klasse={s.schau} stil={{ aspectRatio: plan.breite / plan.laenge }} beiSchwenk={() => setOffen(null)}>
          <Waende plan={plan} />
          {inZeichenfolge(plan.teile).map((t) => {
            const f = t.fahrzeugId ? je.get(t.fahrzeugId) : undefined;
            const gemeinsam = { "data-teil": t.art, "data-id": t.id, style: teilStil(t, plan), ...platzDaten(t, f) };
            if (t.art !== "platz" || !darfVerwalten) {
              return <div key={t.id} role="group" aria-label={ansage(t, f)} className={teilKlasse(t)} {...gemeinsam}><TeilInhalt t={t} f={f} teile={plan.teile} verlinkt hinweise mitMeldungen /></div>;
            }
            return (
              <Popover
                key={t.id} trigger="click" open={offen === t.id} destroyOnHidden title={t.name || "Stellplatz"}
                onOpenChange={(auf) => { if (!auf) setOffen(null); else if (inHand) stelle(inHand, t.id); else setOffen(t.id); }}
                content={<PlatzWahl t={t} f={f} fahrzeuge={fahrzeuge} waehle={(id) => (id ? stelle(id, t.id) : f && stelle(f.id, null))} />}
              >
                <button
                  type="button" aria-label={ansage(t, f)} {...gemeinsam} data-ablage={t.id} data-passt={urteil(t)} data-ueber={zug?.ueber === t.id ? "ja" : undefined}
                  data-weg={f && zug?.fahrzeugId === f.id ? "ja" : undefined} className={`${teilKlasse(t)} ${s.waehlbar}${f ? ` ${s.tragbar}` : ""}`}
                  onPointerDown={(e) => { if (!f || inHand) return; if (e.pointerType !== "touch") e.stopPropagation(); greife(e, f.id); }}
                >
                  {platzInhalt(t, f)}
                </button>
              </Popover>
            );
          })}
        </Leinwand>
      </div>
      {zug && unterwegs ? <div className={s.geist} style={{ left: zug.x, top: zug.y }} aria-hidden><Icons8Ikone name="truck" groesse={18} />{unterwegs.titel}</div> : null}
    </div>
  );
}

function PlatzWahl({ t, f, fahrzeuge, waehle }: { t: PlanTeil; f: HallenFahrzeug | undefined; fahrzeuge: HallenFahrzeug[]; waehle: (id: string | null) => void }) {
  return (
    <div className={s.platzWahl} data-rolle="platz-wahl">
      <Select
        aria-label="Fahrzeug" value={f?.id ?? ""} popupMatchSelectWidth={false} onChange={(id) => waehle(id || null)}
        options={[{ value: "", label: "frei" }, ...auswahlgruppen(t, fahrzeuge).map((g) => ({ label: g.titel, title: g.titel, options: g.fahrzeuge.map((x) => ({ value: x.id, label: x.text })) }))]}
      />
      {platzHinweise(t, f).includes("Maße fehlen") ? <strong className={s.warnung}>Maße fehlen in der Fahrzeugakte</strong> : null}
      {f ? <MeldungsPunkte meldungen={f.meldungen} verlinkt /> : null}
      {f ? <Link href={`/fahrzeug/${f.id}`} className={s.akteLink}>Fahrzeugakte öffnen<Icons8Ikone name="chevron-right" groesse={16} /></Link> : null}
    </div>
  );
}
