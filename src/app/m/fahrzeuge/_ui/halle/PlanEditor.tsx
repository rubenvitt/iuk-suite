"use client";

import { useEffect, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { App, Button, Input, Select } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { useVerlassenSperre } from "@/core/shell/verlassenWache";
import { randomId } from "@/core/zufallsId";
import { hallenplanSpeichernAction } from "../../_actions/technik";
import { cmAlsMeter } from "../../_lib/akte/anzeige";
import {
  auswahlgruppen, grenzen, HOEHE_MAX, inZeichenfolge, istOeffnung, NAME_MAX, RASTER, stelleAb, TEIL_MAX, TEIL_MIN, TEIL_WORT, TEILE_MAX,
  type Hallenplan, type HallenFahrzeug, type PlanTeil, type Schrift, type TeilArt,
} from "../../_lib/halle/regeln";
import {
  aufWand, drehe, dreheTuer, dupliziere, fangeGriff, fangeOrt, fangePunkt, GRIFFE, hatWand, inhaltVon, mitte, neuesTeil, oeffnungsLaenge, START, zieheWand, zwischenEcken,
  type Griff, type Hilfslinie, type Punkt, type Rechteck,
} from "../../_lib/halle/zeichnen";
import { useAktion } from "../akte/useAktion";
import { ansage, platzDaten, platzHinweise, teilKlasse, teilStil, TeilInhalt, Waende } from "./Grundriss";
import { Leinwand, SCHWELLE } from "./Leinwand";
import { MassFeld } from "./MassFeld";
import { beginnVerlauf, verlauf } from "./planVerlauf";
import { Startvorlage } from "./Startvorlage";
import s from "./halle.module.css";

const WERKZEUGE: TeilArt[] = ["halle", "raum", "platz", "tor", "tuer", "fenster", "saeule", "einrichtung"];
/** Bezugsmaß der Ebene. Die Teile liegen in Prozent davon, auch weit darüber hinaus und im Minus. */
const EBENE = { breite: 1000, laenge: 1000 };
/** So nah (Pixel) fängt eine Kante. */
const FANG_PX = 9;
const RICHTUNG: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Am Telefon rücken die Knöpfe zusammen, damit sie in eine Zeile passen (`--knopf` in `.kopf`). */
const KNOPF = { paddingInline: "var(--knopf, 16px)" };

type Zug =
  | { art: "schieben"; id: string; von: Punkt; mit: string[] }
  | { art: "groesse"; id: string; griff: Griff }
  | { art: "zeichnen"; teil: TeilArt; von: Punkt; roh: Punkt; id: string }
  | { art: "oeffnung"; teil: TeilArt; id: string };
/** Was während einer Geste zu sehen ist; erst das Loslassen macht daraus einen Schritt. */
interface Entwurf { teile: PlanTeil[]; linien: Hilfslinie[]; id: string }

const huelle = (teile: readonly PlanTeil[]): Rechteck => (teile.length === 0 ? { x: 0, y: 0, breite: 2000, laenge: 1400 } : grenzen(teile));
const gleich = (a: Rechteck, b: Rechteck) => a.x === b.x && a.y === b.y && a.breite === b.breite && a.laenge === b.laenge;
const inFeld = (e: KeyboardEvent) => (e.target as Element).closest("input, textarea, [role='combobox']") !== null;

/**
 * DEN GRUNDRISS ZEICHNEN (IDA-497), auf dem ganzen Schirm. Oben wählt man, was dazukommt, und zieht es auf oder tippt
 * die Stelle an. Kanten rasten an Kanten und Mitten ein, Tore, Türen und Fenster setzen sich von selbst auf die
 * nächste Wand. Jede Geste ist ein Schritt, der sich zurücknehmen lässt; gespeichert wird erst mit „Speichern“.
 *
 * Mit der Maus greift man ein Teil direkt. Eine Halle, und am Telefon jedes Teil, muss dafür schon ausgewählt sein:
 * sonst schöbe jedes Verschieben des Ausschnitts den Grundriss.
 */
export function PlanEditor({ plan, fahrzeuge, schliessen }: { plan: Hallenplan; fahrzeuge: HallenFahrzeug[]; schliessen: (ergebnis?: "gespeichert" | "geloescht") => void }) {
  const { modal } = App.useApp();
  const [v, schritt] = useReducer(verlauf, { teile: plan.teile, name: plan.name }, beginnVerlauf);
  const { teile, name } = v.jetzt;
  const { laeuft, feldFehler, fuehreAus } = useAktion({ name }, () => "hp-halle");
  const [wahl, setWahl] = useState<string | null>(null);
  const [werkzeug, setWerkzeug] = useState<TeilArt | null>(null);
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [vorschau, setVorschau] = useState<Rechteck | null>(null);
  const [vorlage, setVorlage] = useState(plan.teile.length === 0);
  const [ausschnitt, setAusschnitt] = useState(0);
  const schirm = useRef<HTMLDivElement>(null);
  const ebene = useRef<HTMLDivElement>(null);
  const zug = useRef<Zug | null>(null);
  const geaendert = v.vorher.length > 0 && (teile !== plan.teile || name !== plan.name);
  useVerlassenSperre(geaendert ? { titel: "Grundriss nicht gespeichert", text: "Deine Änderungen am Grundriss gehen verloren." } : null);

  // Die Seite darunter steht still, solange gezeichnet wird.
  useEffect(() => {
    const alt = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    schirm.current?.focus();
    return () => { document.body.style.overflow = alt; };
  }, []);

  const je = new Map(fahrzeuge.map((f) => [f.id, f]));
  const gezeigt = entwurf?.teile ?? teile;
  const aktiv = gezeigt.find((t) => t.id === (entwurf?.id ?? wahl)) ?? null;
  const voll = teile.length >= TEILE_MAX;

  const setze = (neu: PlanTeil[], schluessel?: string) => schritt({ was: "setze", stand: { teile: neu, name }, schluessel });
  const patch = (id: string, p: Partial<PlanTeil>, feld: string) => {
    const alt = teile.find((t) => t.id === id);
    if (!alt) return;
    const neu = { ...alt, ...p };
    setze(zieheWand(alt, neu, teile).map((t) => (t.id === id ? neu : t)), `${id}.${feld}`);
  };
  const entferne = (id: string) => { setze(teile.filter((t) => t.id !== id)); setWahl(null); };
  const kopiere = (t: PlanTeil) => {
    if (voll) return;
    const neu = dupliziere(randomId(), t, teile);
    setze([...teile, neu]);
    setWahl(neu.id);
  };
  /** Um die Mitte; eine Tür schlägt anders auf, ein Tor oder Fenster in einer Wand dreht sich nicht. */
  const drehbar = (t: PlanTeil) => t.art === "tuer" || !istOeffnung(t.art) || !hatWand(teile);
  const wende = (t: PlanTeil) => setze(teile.map((x) => (x.id !== t.id ? x : x.art === "tuer" && hatWand(teile) ? dreheTuer(x) : drehe(x))));

  /** Zeigerstelle in Zentimetern. */
  const punkt = (e: { clientX: number; clientY: number }): Punkt => {
    const r = ebene.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * EBENE.breite, y: ((e.clientY - r.top) / r.height) * EBENE.laenge };
  };
  const toleranz = () => (FANG_PX * EBENE.breite) / (ebene.current?.getBoundingClientRect().width || EBENE.breite);

  const oeffnung = (art: TeilArt, p: Punkt): Rechteck => {
    const { breite, laenge } = START[art];
    return aufWand(p, breite, teile, toleranz()) ?? fangeOrt({ x: p.x - breite / 2, y: p.y - laenge / 2, breite, laenge }, teile, toleranz()).r;
  };
  const beginne = (e: PointerEvent): boolean => {
    schirm.current?.focus({ preventScroll: true });
    const ziel = e.target as Element;
    const p = punkt(e);
    if (werkzeug) {
      if (voll) return false;
      const id = randomId();
      setVorschau(null);
      if (istOeffnung(werkzeug)) {
        zug.current = { art: "oeffnung", teil: werkzeug, id };
        setEntwurf({ id, linien: [], teile: [...teile, neuesTeil(id, werkzeug, oeffnung(werkzeug, p), teile)] });
      } else zug.current = { art: "zeichnen", teil: werkzeug, von: fangePunkt(p, teile, toleranz()), roh: p, id };
      return true;
    }
    const griff = ziel.closest("[data-griff]")?.getAttribute("data-griff") as Griff | null | undefined;
    if (griff && aktiv) {
      zug.current = { art: "groesse", id: aktiv.id, griff };
      return true;
    }
    const t = teile.find((x) => x.id === ziel.closest("[data-id]")?.getAttribute("data-id"));
    if (!t || (t.id !== wahl && (t.art === "halle" || e.pointerType === "touch"))) return false;
    setWahl(t.id);
    zug.current = { art: "schieben", id: t.id, von: p, mit: inhaltVon(t, teile) };
    return true;
  };
  const bewege = (e: PointerEvent) => {
    const z = zug.current;
    const p = punkt(e);
    if (!z) {
      if (werkzeug && istOeffnung(werkzeug) && e.pointerType === "mouse") setVorschau(oeffnung(werkzeug, p));
      return;
    }
    if (z.art === "oeffnung") {
      setEntwurf({ id: z.id, linien: [], teile: [...teile, neuesTeil(z.id, z.teil, oeffnung(z.teil, p), teile)] });
      return;
    }
    if (z.art === "zeichnen") {
      if (Math.hypot(p.x - z.roh.x, p.y - z.roh.y) < (toleranz() / FANG_PX) * SCHWELLE) return;
      setEntwurf({ id: z.id, linien: [], teile: [...teile, neuesTeil(z.id, z.teil, zwischenEcken(z.von, fangePunkt(p, teile, toleranz())), teile)] });
      return;
    }
    const alt = teile.find((t) => t.id === z.id);
    if (!alt) return;
    if (z.art === "groesse") {
      const andere = teile.filter((t) => t.id !== alt.id && !istOeffnung(t.art));
      const { r, linien } = fangeGriff(alt, z.griff, p, andere, toleranz());
      setEntwurf({ id: alt.id, linien, teile: zieheWand(alt, r, teile).map((t) => (t.id === alt.id ? { ...t, ...r } : t)) });
      return;
    }
    const weg = { x: p.x - z.von.x, y: p.y - z.von.y };
    if (!entwurf && Math.hypot(weg.x, weg.y) < (toleranz() / FANG_PX) * SCHWELLE) return;
    if (istOeffnung(alt.art) && hatWand(teile)) {
      const m = mitte(alt);
      const r = aufWand({ x: m.x + weg.x, y: m.y + weg.y }, oeffnungsLaenge(alt), teile, toleranz())!;
      setEntwurf({ id: alt.id, linien: [], teile: teile.map((t) => (t.id === alt.id ? { ...t, ...r } : t)) });
      return;
    }
    const mit = new Set(z.mit);
    const andere = teile.filter((t) => t.id !== alt.id && !mit.has(t.id) && !istOeffnung(t.art));
    const { r, linien } = fangeOrt({ ...alt, x: alt.x + weg.x, y: alt.y + weg.y }, andere, toleranz());
    const [dx, dy] = [r.x - alt.x, r.y - alt.y];
    setEntwurf({ id: alt.id, linien, teile: teile.map((t) => (t.id === alt.id || mit.has(t.id) ? { ...t, x: t.x + dx, y: t.y + dy } : t)) });
  };
  const beende = () => {
    const z = zug.current;
    zug.current = null;
    if (!z) return;
    let fertig = entwurf;
    if (!fertig && z.art === "zeichnen") {
      // Nur angetippt: das Teil in seiner üblichen Größe, mit der Mitte dort.
      const { breite, laenge } = START[z.teil];
      const { r } = fangeOrt({ x: z.roh.x - breite / 2, y: z.roh.y - laenge / 2, breite, laenge }, teile, toleranz());
      fertig = { id: z.id, linien: [], teile: [...teile, neuesTeil(z.id, z.teil, r, teile)] };
    }
    setEntwurf(null);
    if (!fertig) return;
    const { id } = fertig;
    const alt = teile.find((t) => t.id === id);
    const neu = fertig.teile.find((t) => t.id === id)!;
    if (!alt || !gleich(alt, neu)) setze(fertig.teile);
    setWahl(id);
    setWerkzeug(null);
  };
  const brichAb = () => { zug.current = null; setEntwurf(null); setVorschau(null); };
  /** Wer etwas groß zieht, will es ganz sehen; wer etwas verschiebt, dorthin, wo er hinzieht. */
  const amRand = () => {
    const z = zug.current;
    const seiten = z?.art === "groesse" ? z.griff : "no";
    return { zoom: z?.art === "zeichnen" || z?.art === "groesse", quer: /[ow]/.test(seiten), laengs: /[ns]/.test(seiten) };
  };
  const tippe = (e: PointerEvent) => setWahl((e.target as Element).closest("[data-id]")?.getAttribute("data-id") ?? null);

  const taste = (e: KeyboardEvent) => {
    const strg = e.ctrlKey || e.metaKey;
    if (inFeld(e)) return;
    const k = e.key.toLowerCase();
    if (strg && k === "z") { e.preventDefault(); schritt({ was: e.shiftKey ? "vor" : "zurueck" }); return; }
    if (strg && k === "y") { e.preventDefault(); schritt({ was: "vor" }); return; }
    if (e.key === "Escape") {
      if (zug.current) brichAb(); else if (werkzeug) { setWerkzeug(null); setVorschau(null); } else setWahl(null);
      return;
    }
    const t = teile.find((x) => x.id === ((e.target as Element).closest("[data-id]")?.getAttribute("data-id") ?? wahl));
    if (!t) return;
    if (strg && k === "d") { e.preventDefault(); kopiere(t); return; }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); entferne(t.id); return; }
    const r = RICHTUNG[e.key];
    if (!r || strg) return;
    e.preventDefault();
    const weit = e.shiftKey ? 100 : RASTER;
    const mit = new Set([t.id, ...inhaltVon(t, teile)]);
    setWahl(t.id);
    setze(teile.map((x) => (mit.has(x.id) ? { ...x, x: x.x + r[0] * weit, y: x.y + r[1] * weit } : x)), `${t.id}.pfeil`);
  };

  const abbrechen = () => {
    if (!geaendert) return schliessen();
    modal.confirm({ title: "Änderungen verwerfen?", okText: "Verwerfen", cancelText: "Weiter zeichnen", onOk: () => schliessen() });
  };
  const speichere = (liste: PlanTeil[]) => fuehreAus(
    () => hallenplanSpeichernAction(plan.id, { standort: plan.standort, stand: plan.stand, name: name.trim(), teile: liste }),
    liste.length > 0 ? "Grundriss gespeichert." : `${plan.name} gelöscht.`, () => schliessen(liste.length > 0 ? "gespeichert" : "geloescht"),
  );
  const loeschen = () => modal.confirm({
    title: `${plan.name} löschen?`, content: "Der Grundriss ist danach weg, seine Fahrzeuge haben keinen Stellplatz mehr.",
    okText: "Löschen", okButtonProps: { danger: true }, cancelText: "Abbrechen", autoFocusButton: "cancel", onOk: () => speichere([]),
  });

  const fz = aktiv?.fahrzeugId ? je.get(aktiv.fahrzeugId) : undefined;
  const griffe = !aktiv || werkzeug ? [] : istOeffnung(aktiv.art) ? (aktiv.breite >= aktiv.laenge ? (["w", "o"] as const) : (["n", "s"] as const)) : GRIFFE;
  const masse = aktiv ? (istOeffnung(aktiv.art) ? `${cmAlsMeter(oeffnungsLaenge(aktiv))} m` : `${cmAlsMeter(aktiv.breite)} × ${cmAlsMeter(aktiv.laenge)} m`) : "";
  const prozent = (cm: number) => `${(cm / EBENE.breite) * 100}%`;

  return createPortal(
    <div ref={schirm} className={s.schirm} role="dialog" aria-modal aria-label={`Grundriss ${plan.standort}`} tabIndex={-1} onKeyDown={taste} data-rolle="plan-editor">
      <div className={s.kopf}>
        <div className={s.titel}><strong>{name || plan.name}</strong><span>{plan.standort}</span></div>
        <div className={s.schritte}>
          <Button aria-label="Rückgängig" icon={<Icons8Ikone name="undo" />} disabled={v.vorher.length === 0} onClick={() => schritt({ was: "zurueck" })} />
          <Button aria-label="Wiederholen" icon={<Icons8Ikone name="redo" />} disabled={v.nachher.length === 0} onClick={() => schritt({ was: "vor" })} />
        </div>
        <Button style={KNOPF} onClick={abbrechen}>Abbrechen</Button>
        <Button type="primary" style={KNOPF} loading={laeuft} disabled={teile.length === 0 || vorlage} onClick={() => speichere(teile)}>Speichern</Button>
      </div>

      {vorlage ? (
        <Startvorlage
          uebernimm={(neu) => { if (neu.length > 0) { setze(neu); setAusschnitt((n) => n + 1); } else setWerkzeug("halle"); setVorlage(false); }}
        />
      ) : (
        <div className={s.arbeit}>
          <div className={s.werkzeuge} role="toolbar" aria-label="Hinzufügen">
            {WERKZEUGE.map((art) => (
              <button
                key={art} type="button" className={s.werkzeug} aria-pressed={werkzeug === art} disabled={voll} data-werkzeug={art}
                onClick={() => { setWerkzeug((alt) => (alt === art ? null : art)); setVorschau(null); setWahl(null); }}
              >
                <span className={`${s.muster} ${teilKlasse({ art })}`} aria-hidden />{TEIL_WORT[art]}
              </button>
            ))}
          </div>

          <Leinwand
            key={ausschnitt} zeichnen flaeche={EBENE} rahmen={huelle(gezeigt)} ebene={ebene} klasse={s.brett} ebenenKlasse={werkzeug ? s.zeichnend : ""}
            stil={{ cursor: werkzeug ? "crosshair" : undefined }} beginne={beginne} bewege={bewege} beende={beende} brichAb={brichAb} amRand={amRand} tippe={tippe}
          >
            <Waende plan={{ ...EBENE, teile: gezeigt }} />
            {inZeichenfolge(gezeigt).map((t) => {
              const f = t.fahrzeugId ? je.get(t.fahrzeugId) : undefined;
              return (
                <button
                  key={t.id} type="button" aria-label={ansage(t, f)} aria-pressed={t.id === aktiv?.id} data-teil={t.art} data-id={t.id} {...platzDaten(t, f)}
                  className={`${teilKlasse(t)} ${s.greifbar}${t.id === aktiv?.id ? ` ${s.gewaehlt}` : ""}`} style={teilStil(t, EBENE)}
                  // Mit der Maus wählt schon der Druck; ein Klick ohne Zeiger kommt von der Tastatur.
                  onClick={(e) => { if (e.detail === 0) setWahl(t.id); }}
                >
                  <TeilInhalt t={t} f={f} teile={gezeigt} hinweise />
                </button>
              );
            })}
            {vorschau && werkzeug ? <div className={`${teilKlasse({ art: werkzeug })} ${s.vorschau}`} style={teilStil(vorschau, EBENE)} /> : null}
            {entwurf?.linien.map((l) => (
              <div
                key={l.achse} className={s.hilfslinie} data-achse={l.achse}
                style={l.achse === "x" ? { left: prozent(l.wert), top: prozent(l.von), height: prozent(l.bis - l.von) } : { top: prozent(l.wert), left: prozent(l.von), width: prozent(l.bis - l.von) }}
              />
            ))}
            {aktiv ? (
              <div className={s.auswahl} style={teilStil(aktiv, EBENE)}>
                {griffe.map((g) => <span key={g} className={s.griff} data-griff={g} />)}
                <span className={s.massband} data-rolle="mass">{masse}</span>
              </div>
            ) : null}
          </Leinwand>

          <aside className={s.seitenfeld} data-leer={aktiv ? undefined : "ja"}>
            {aktiv ? (
              <section className={s.gruppe} aria-label={TEIL_WORT[aktiv.art]} data-rolle="eigenschaften" data-art={aktiv.art} key={aktiv.id}>
                <h2>{TEIL_WORT[aktiv.art]}</h2>
                {(istOeffnung(aktiv.art) && aktiv.art !== "tor") || aktiv.art === "saeule" ? null : (
                  <div className={s.feld}>
                    <label htmlFor="hp-name">Name</label>
                    <Input id="hp-name" maxLength={NAME_MAX} value={aktiv.name} onChange={(e) => patch(aktiv.id, { name: e.target.value }, "name")} />
                  </div>
                )}
                {aktiv.art === "platz" ? (
                  <div className={s.feld}>
                    <label htmlFor="hp-fahrzeug">Fahrzeug</label>
                    <Select
                      id="hp-fahrzeug" value={aktiv.fahrzeugId ?? ""} popupMatchSelectWidth={false} onChange={(id) => setze(stelleAb(teile, aktiv.id, id || null))}
                      options={[{ value: "", label: "frei" }, ...auswahlgruppen(aktiv, fahrzeuge).map((g) => ({ label: g.titel, title: g.titel, options: g.fahrzeuge.map((x) => ({ value: x.id, label: x.text })) }))]}
                    />
                    {platzHinweise(aktiv, fz).map((w) => <strong key={w} className={s.warnung}>{w === "Maße fehlen" ? "Maße fehlen in der Fahrzeugakte" : w}</strong>)}
                  </div>
                ) : null}
                {istOeffnung(aktiv.art) ? (
                  <MassFeld
                    id="hp-breite" wort="Breite" wert={oeffnungsLaenge(aktiv)} min={30} max={TEIL_MAX}
                    setze={(cm) => patch(aktiv.id, aktiv.breite >= aktiv.laenge ? { breite: cm! } : { laenge: cm! }, "breite")}
                  />
                ) : (
                  <div className={aktiv.art === "platz" ? s.drei : s.zwei}>
                    <MassFeld id="hp-breite" wort="Breite" wert={aktiv.breite} min={TEIL_MIN} max={TEIL_MAX} setze={(cm) => patch(aktiv.id, { breite: cm! }, "breite")} />
                    <MassFeld id="hp-laenge" wort="Länge" wert={aktiv.laenge} min={TEIL_MIN} max={TEIL_MAX} setze={(cm) => patch(aktiv.id, { laenge: cm! }, "laenge")} />
                    {aktiv.art === "platz" ? <MassFeld id="hp-hoehe" wort="Höhe" wert={aktiv.hoehe} min={TEIL_MIN} max={HOEHE_MAX} leer setze={(cm) => patch(aktiv.id, { hoehe: cm }, "hoehe")} /> : null}
                  </div>
                )}
                {aktiv.art === "platz" ? (
                  <div className={s.feld}>
                    <label htmlFor="hp-schrift">Schrift</label>
                    <Select<Schrift | "auto">
                      id="hp-schrift" value={aktiv.schrift ?? "auto"} popupMatchSelectWidth={false}
                      onChange={(x) => patch(aktiv.id, { schrift: x === "auto" ? undefined : x }, "schrift")}
                      options={[{ value: "auto", label: "Hochkant, wenn es eng ist" }, { value: "quer", label: "Immer quer" }, { value: "hoch", label: "Immer hochkant" }]}
                    />
                  </div>
                ) : null}
                <div className={s.knoepfe}>
                  <Button disabled={voll} icon={<Icons8Ikone name="copy" />} onClick={() => kopiere(aktiv)}>Duplizieren</Button>
                  {drehbar(aktiv) ? <Button onClick={() => wende(aktiv)}>Drehen</Button> : null}
                  <Button icon={<Icons8Ikone name="trash" />} onClick={() => entferne(aktiv.id)}>Entfernen</Button>
                </div>
              </section>
            ) : (
              <section className={s.gruppe} aria-label="Halle">
                <div className={s.feld}>
                  <label htmlFor="hp-halle">Name der Halle</label>
                  <Input
                    id="hp-halle" maxLength={NAME_MAX} value={name} status={feldFehler.name || name.trim() === "" ? "error" : undefined}
                    aria-invalid={feldFehler.name ? true : undefined} aria-describedby={feldFehler.name ? "hp-halle-fehler" : undefined}
                    onChange={(e) => schritt({ was: "setze", stand: { teile, name: e.target.value }, schluessel: "halle.name" })}
                  />
                  {feldFehler.name ? <strong id="hp-halle-fehler" className={s.warnung}>{feldFehler.name}</strong> : null}
                </div>
                {plan.stand > 0 ? <Button icon={<Icons8Ikone name="trash" />} onClick={loeschen}>Halle löschen</Button> : null}
              </section>
            )}
          </aside>
        </div>
      )}
    </div>,
    document.body,
  );
}
