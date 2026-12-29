"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { App, Button, Input, Select } from "antd";
import { useVerlassenSperre } from "@/core/shell/verlassenWache";
import { randomId } from "@/core/zufallsId";
import { hallenplanSpeichernAction } from "../../_actions/technik";
import { cmAlsMeter, meterAlsCm } from "../../_lib/akte/anzeige";
import {
  aufRaster, auswahlgruppen, drehe, FLAECHE_MAX, HOEHE_MAX, inZeichenfolge, klemme, mindestFlaeche, NAME_MAX, neuesTeil, RASTER, stelleAb, TEIL_ARTEN, TEIL_MIN,
  TEIL_WORT, TEILE_MAX, type Hallenplan, type HallenFahrzeug, type PlanTeil,
} from "../../_lib/halle/regeln";
import { useAktion } from "../akte/useAktion";
import { ansage, flaecheStil, platzDaten, platzHinweise, teilKlasse, teilStil, TeilInhalt, Waende } from "./Grundriss";
import s from "./halle.module.css";

type Zug = { art: "schieben" | "groesse"; von: { x: number; y: number }; teil: PlanTeil };

const RICHTUNG: Record<string, readonly [number, number]> = { ArrowLeft: [-RASTER, 0], ArrowRight: [RASTER, 0], ArrowUp: [0, -RASTER], ArrowDown: [0, RASTER] };

/** Ein Maß in Metern mit Komma. Was noch keine Zahl im Rahmen ist, bleibt stehen, bis das Feld den Fokus verliert. */
function MassFeld({ id, wort, wert, min, max, leer = false, setze }: { id: string; wort: string; wert: number | null; min: number; max: number; leer?: boolean; setze: (cm: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const cm = text === null ? wert : meterAlsCm(text);
  const gueltig = cm === null ? leer : cm !== "ungueltig" && cm >= min && cm <= max;
  return (
    <div className={s.feld}>
      <label htmlFor={id}>{wort}</label>
      <Input
        id={id} inputMode="decimal" suffix="m" value={text ?? cmAlsMeter(wert)} status={gueltig ? undefined : "error"}
        onChange={(e) => {
          setText(e.target.value);
          const neu = meterAlsCm(e.target.value);
          if (neu === null ? leer : neu !== "ungueltig" && neu >= min && neu <= max) setze(neu as number | null);
        }}
        onBlur={() => setText(null)}
      />
    </div>
  );
}

/**
 * DEN GRUNDRISS BEARBEITEN (IDA-492): Teile hinzufügen, ziehen, am Griff vergrößern, drehen, benennen und
 * Stellplätzen ein Fahrzeug geben. Mit der Tastatur schieben die Pfeile, mit Umschalt ändern sie die Größe. Alles
 * bleibt hier, bis „Speichern“ den ganzen Plan schickt. Passt ein Fahrzeug nicht, steht das da und sperrt nichts.
 */
export function PlanEditor({ plan, fahrzeuge, schliessen }: { plan: Hallenplan; fahrzeuge: HallenFahrzeug[]; schliessen: () => void }) {
  const { modal } = App.useApp();
  const { laeuft, fuehreAus } = useAktion();
  const [flaeche, setFlaeche] = useState({ breite: plan.breite, laenge: plan.laenge });
  const [teile, setTeile] = useState<PlanTeil[]>(plan.teile);
  const [wahl, setWahl] = useState<string | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const grund = useRef<HTMLDivElement>(null);
  const zug = useRef<Zug | null>(null);
  useVerlassenSperre(geaendert ? { titel: "Grundriss nicht gespeichert", text: "Deine Änderungen am Grundriss gehen verloren." } : null);

  const je = new Map(fahrzeuge.map((f) => [f.id, f]));
  const aktiv = teile.find((t) => t.id === wahl) ?? null;
  const mindest = mindestFlaeche(teile);

  const aendere = (neu: (alt: PlanTeil[]) => PlanTeil[]) => { setTeile(neu); setGeaendert(true); };
  const setze = (id: string, patch: Partial<PlanTeil>) => aendere((alt) => alt.map((t) => (t.id === id ? klemme({ ...t, ...patch }, flaeche) : t)));

  /** Zeigerstelle in Zentimetern auf der Fläche. */
  const punkt = (e: { clientX: number; clientY: number }) => {
    const r = grund.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * flaeche.breite, y: ((e.clientY - r.top) / r.height) * flaeche.laenge };
  };
  const greife = (e: PointerEvent, teil: PlanTeil, art: Zug["art"]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setWahl(teil.id);
    zug.current = { art, von: punkt(e), teil };
    grund.current?.setPointerCapture?.(e.pointerId);
  };
  const ziehe = (e: PointerEvent) => {
    const z = zug.current;
    if (!z) return;
    const p = punkt(e);
    const [dx, dy] = [aufRaster(p.x - z.von.x), aufRaster(p.y - z.von.y)];
    const t = z.teil;
    const jetzt = teile.find((x) => x.id === t.id);
    if (!jetzt) return;
    const neu = klemme(z.art === "schieben"
      ? { ...jetzt, x: t.x + dx, y: t.y + dy }
      : { ...jetzt, breite: Math.min(t.breite + dx, flaeche.breite - t.x), laenge: Math.min(t.laenge + dy, flaeche.laenge - t.y) }, flaeche);
    if (neu.x === jetzt.x && neu.y === jetzt.y && neu.breite === jetzt.breite && neu.laenge === jetzt.laenge) return;
    setze(t.id, neu);
  };
  const taste = (e: KeyboardEvent, t: PlanTeil) => {
    const r = RICHTUNG[e.key];
    if (!r) return;
    e.preventDefault();
    setWahl(t.id);
    setze(t.id, e.shiftKey
      ? { breite: Math.min(t.breite + r[0], flaeche.breite - t.x), laenge: Math.min(t.laenge + r[1], flaeche.laenge - t.y) }
      : { x: t.x + r[0], y: t.y + r[1] });
  };
  const abbrechen = () => {
    if (!geaendert) return schliessen();
    modal.confirm({ title: "Änderungen verwerfen?", okText: "Verwerfen", cancelText: "Weiter bearbeiten", onOk: schliessen });
  };

  const fz = aktiv?.fahrzeugId ? je.get(aktiv.fahrzeugId) : undefined;
  const masse = fz ? [fz.masse.laengeCm, fz.masse.breiteCm, fz.masse.hoeheCm] : [];
  return (
    <div className={s.editor} data-rolle="plan-editor">
      <div className={s.rahmen}>
        <div
          ref={grund} className={`${s.flaeche} ${s.raster}`} data-rolle="flaeche"
          style={{ ...flaecheStil(flaeche), backgroundSize: `${10000 / flaeche.breite}% ${10000 / flaeche.laenge}%` }}
          onPointerDown={() => setWahl(null)} onPointerMove={ziehe} onPointerUp={() => { zug.current = null; }} onPointerCancel={() => { zug.current = null; }}
        >
          <Waende plan={{ ...flaeche, teile }} />
          {inZeichenfolge(teile).map((t) => {
            const f = t.fahrzeugId ? je.get(t.fahrzeugId) : undefined;
            return (
              <button
                key={t.id} type="button" aria-label={ansage(t, f)} aria-pressed={t.id === wahl} data-teil={t.art} {...platzDaten(t, f)}
                className={`${teilKlasse(t)} ${s.greifbar}${t.id === wahl ? ` ${s.gewaehlt}` : ""}`} style={teilStil(t, flaeche)}
                onPointerDown={(e) => greife(e, t, "schieben")} onKeyDown={(e) => taste(e, t)} onClick={() => setWahl(t.id)}
              >
                <TeilInhalt t={t} f={f} hinweise />
              </button>
            );
          })}
          {aktiv ? (
            <div
              className={s.griff} data-rolle="griff" aria-hidden onPointerDown={(e) => greife(e, aktiv, "groesse")}
              style={{ left: `${((aktiv.x + aktiv.breite) / flaeche.breite) * 100}%`, top: `${((aktiv.y + aktiv.laenge) / flaeche.laenge) * 100}%` }}
            />
          ) : null}
        </div>
      </div>

      <div className={s.seitenfeld}>
        <div className={s.zwei}>
          <Button onClick={abbrechen}>Abbrechen</Button>
          <Button
            type="primary" loading={laeuft}
            onClick={() => fuehreAus(() => hallenplanSpeichernAction(plan.standort, { stand: plan.stand, ...flaeche, teile }), "Grundriss gespeichert.", schliessen)}
          >
            Speichern
          </Button>
        </div>
        <section className={s.gruppe}>
          <h2>Hinzufügen</h2>
          <div className={s.zwei}>
            {TEIL_ARTEN.map((art) => (
              <Button
                key={art} disabled={teile.length >= TEILE_MAX}
                onClick={() => { const neu = neuesTeil(randomId(), art, teile, flaeche); aendere((alt) => [...alt, neu]); setWahl(neu.id); }}
              >
                {TEIL_WORT[art]}
              </Button>
            ))}
          </div>
        </section>
        {aktiv ? (
          <section className={s.gruppe} aria-label={TEIL_WORT[aktiv.art]} data-rolle="eigenschaften" key={aktiv.id}>
            <h2>{TEIL_WORT[aktiv.art]}</h2>
            <div className={s.feld}>
              <label htmlFor="hp-name">Name</label>
              <Input id="hp-name" maxLength={NAME_MAX} value={aktiv.name} onChange={(e) => setze(aktiv.id, { name: e.target.value })} />
            </div>
            {aktiv.art === "platz" ? (
              <div className={s.feld}>
                <label htmlFor="hp-fahrzeug">Fahrzeug</label>
                <Select
                  id="hp-fahrzeug" value={aktiv.fahrzeugId ?? ""} popupMatchSelectWidth={false}
                  onChange={(id) => aendere((alt) => stelleAb(alt, aktiv.id, id || null))}
                  options={[{ value: "", label: "frei" }, ...auswahlgruppen(aktiv, fahrzeuge).map((g) => ({ label: g.titel, title: g.titel, options: g.fahrzeuge.map((x) => ({ value: x.id, label: x.text })) }))]}
                />
                {fz ? (
                  <p className={s.masse} data-rolle="fahrzeug-masse">
                    {masse.every((m) => m !== null) ? `${masse.map((m) => cmAlsMeter(m)).join(" × ")} m` : null}
                    {platzHinweise(aktiv, fz).map((w) => <strong key={w} className={s.warnung}>{w === "Maße fehlen" ? "Maße fehlen in der Fahrzeugakte" : w}</strong>)}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className={aktiv.art === "platz" ? s.drei : s.zwei}>
              <MassFeld id="hp-breite" wort="Breite" wert={aktiv.breite} min={TEIL_MIN} max={flaeche.breite} setze={(v) => setze(aktiv.id, { breite: v! })} />
              <MassFeld id="hp-laenge" wort="Länge" wert={aktiv.laenge} min={TEIL_MIN} max={flaeche.laenge} setze={(v) => setze(aktiv.id, { laenge: v! })} />
              {aktiv.art === "platz" ? <MassFeld id="hp-hoehe" wort="Höhe" wert={aktiv.hoehe} min={TEIL_MIN} max={HOEHE_MAX} leer setze={(v) => setze(aktiv.id, { hoehe: v })} /> : null}
            </div>
            <div className={s.zwei}>
              <Button onClick={() => setze(aktiv.id, drehe(aktiv, flaeche))}>Drehen</Button>
              <Button onClick={() => { aendere((alt) => alt.filter((t) => t.id !== aktiv.id)); setWahl(null); }}>Entfernen</Button>
            </div>
          </section>
        ) : (
          <section className={s.gruppe} aria-label="Fläche">
            <h2>Fläche</h2>
            <div className={s.zwei}>
              <MassFeld id="hp-flaeche-breite" wort="Breite" wert={flaeche.breite} min={mindest.breite} max={FLAECHE_MAX} setze={(v) => { setFlaeche((f) => ({ ...f, breite: v! })); setGeaendert(true); }} />
              <MassFeld id="hp-flaeche-laenge" wort="Länge" wert={flaeche.laenge} min={mindest.laenge} max={FLAECHE_MAX} setze={(v) => { setFlaeche((f) => ({ ...f, laenge: v! })); setGeaendert(true); }} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
