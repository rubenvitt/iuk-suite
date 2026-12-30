"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent as PE } from "react";
import { createPortal } from "react-dom";
import { Button, Input, InputNumber } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { randomId } from "@/core/zufallsId";
import { NOTIZ_MAX, PUNKT_MAX } from "../_lib/eingabe";
import { ANLASS_NAME, type Anlass } from "../_lib/fristen";
import { zahlwort } from "../_lib/geraeteFilter";
import type { Takt } from "../_lib/pruefplan";
import { INTERVALLE, jeText, kurzText, oft, type JahrTermin, type PlanSchritt } from "../_lib/wartungsplan";
import { farbeVon, Stapel } from "./bausteine";
import p from "./pult.module.css";

const ANLAESSE = ["einsatz", "rueckkehr"] as const;
/** Womit ein Schritt nach Betriebsstunden beginnt. */
const STUNDEN_START = 100;

/** Wie oft, als Pillen. Noch einmal antippen wählt ab, wenn es auch nach Betriebsstunden geht. */
export function Pillen({ monate, setMonate, name, abwaehlbar = false }: { monate: number | null; setMonate: (m: number | null) => void; name: string; abwaehlbar?: boolean }) {
  return (
    <div className={p.pillen} role="radiogroup" aria-label={name}>
      {[...new Set([...INTERVALLE, ...(monate ? [monate] : [])])].sort((a, b) => a - b).map((x) => (
        <button key={x} type="button" role="radio" aria-checked={x === monate} onClick={() => (x !== monate ? setMonate(x) : abwaehlbar && setMonate(null))}>{kurzText(x)}</button>
      ))}
    </div>
  );
}

/** Eine Spalte der Tafel: `m3`, `stunden`, `einsatz`, `rueckkehr`. */
type Spalte = string;
const spalteVon = (s: PlanSchritt): Spalte => s.anlass ?? (s.monate ? `m${s.monate}` : "stunden");
const monateVon = (sp: Spalte): number | null => (sp.startsWith("m") ? Number(sp.slice(1)) : null);
const spaltenRang = (sp: Spalte): number => monateVon(sp) ?? { stunden: 1000, einsatz: 1001, rueckkehr: 1002 }[sp] ?? 0;
const spaltenName = (sp: Spalte): string => { const m = monateVon(sp); return m ? jeText(m) : sp === "stunden" ? "Nach Betriebsstunden" : ANLASS_NAME[sp as Anlass]; };
const taktIn = (sp: Spalte, s: Takt | null): Takt & { anlass: Anlass | null } => ({
  monate: monateVon(sp), stunden: sp === "stunden" ? s?.stunden ?? STUNDEN_START : monateVon(sp) ? s?.stunden ?? null : null, anlass: sp === "einsatz" || sp === "rueckkehr" ? sp : null,
});

function versetzt(l: readonly PlanSchritt[], id: string, sp: Spalte, vor: string | null, heute: string): PlanSchritt[] {
  const alt = l.find((x) => x.id === id)!;
  const s: PlanSchritt = spalteVon(alt) === sp ? alt : { ...alt, ...taktIn(sp, alt), seit: heute };
  const rest = l.filter((x) => x.id !== id);
  const i = vor ? rest.findIndex((x) => x.id === vor) : -1;
  return i < 0 ? [...rest, s] : [...rest.slice(0, i), s, ...rest.slice(i)];
}

interface Zug { id: string; x: number; y: number; dx: number; dy: number; b: number; sp: Spalte; vor: string | null }

/**
 * DER WARTUNGSPLAN ALS TAFEL (IDA-520): eine Spalte je Intervall, die Schritte lassen sich ziehen, auch am Telefon (am
 * Griff). Darüber das Wartungsjahr; ein Termin angetippt hebt hervor, was dann dran ist. Ohne Zeigen und Ziehen geht
 * dasselbe über die geöffnete Karte.
 *
 * In der Akte (`kipp`) gehören die Schritte dem Plan und lassen sich nur an- und abschalten; `nurHier` sind die eigenen.
 */
export function Tafel({ schritte, setSchritte, termine, platz, heute, mitStunden, kipp, aus, nurHier, hinweis }: {
  schritte: readonly PlanSchritt[];
  setSchritte: (l: PlanSchritt[], was?: string) => void;
  termine: (an: PlanSchritt[]) => JahrTermin<PlanSchritt>[];
  platz: string;
  heute: string;
  mitStunden: boolean;
  kipp?: (id: string) => void;
  aus?: ReadonlySet<string>;
  nurHier?: ReadonlySet<string>;
  /** Eine zweite Zeile auf der Karte, etwa „Im Plan: jedes Halbjahr“. */
  hinweis?: (id: string) => string | null;
}) {
  const [mehr, setMehr] = useState<Spalte[]>([]);
  const [offen, setOffen] = useState<string | null>(null);
  const [auf, setAuf] = useState<number | null>(null);
  const [zug, setZug] = useState<Zug | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const alt = useRef(new Map<string, { x: number; y: number }>());
  const gezogen = useRef(false);
  const eigen = (s: PlanSchritt) => !kipp || !!nurHier?.has(s.id);

  const sicht = zug ? versetzt(schritte, zug.id, zug.sp, zug.vor, heute) : schritte;
  const spalten = [...new Set<Spalte>(["m3", "m6", "m12", ...schritte.map(spalteVon), ...mehr])].sort((a, b) => spaltenRang(a) - spaltenRang(b));
  const weitere: Spalte[] = [...INTERVALLE.map((m) => `m${m}`), ...(mitStunden ? ["stunden"] : []), ...ANLAESSE].filter((sp) => !spalten.includes(sp));
  const jahr = termine(sicht.filter((s) => !aus?.has(s.id)));
  const gewaehlt = auf !== null && jahr[auf] ? auf : null;
  const dann = gewaehlt !== null ? new Set(jahr[gewaehlt].schritte.map((s) => s.id)) : null;

  // Karten gleiten an ihren neuen Platz.
  useLayoutEffect(() => {
    const neu = new Map<string, { x: number; y: number }>();
    const ruhig = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    ref.current?.querySelectorAll<HTMLElement>("[data-karte]").forEach((k) => {
      const r = k.closest<HTMLElement>("[data-spalte]")!.getBoundingClientRect();
      const ul = k.parentElement!;
      const pos = { x: r.left + ul.offsetLeft + k.offsetLeft, y: r.top + window.scrollY + ul.offsetTop + k.offsetTop };
      const v = alt.current.get(k.dataset.karte!);
      neu.set(k.dataset.karte!, pos);
      if (v && !ruhig && Math.abs(v.x - pos.x) + Math.abs(v.y - pos.y) > 1) {
        k.animate([{ transform: `translate(${v.x - pos.x}px,${v.y - pos.y}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.9,.25,1)" });
      }
    });
    alt.current = neu;
  });

  const nimm = (e: PE<HTMLElement>, s: PlanSchritt) => {
    gezogen.current = false;
    const ziel = e.target as Element;
    if (!eigen(s) || e.button || ziel.closest("input,textarea,[data-blatt]")) return;
    // Am Telefon nur am Griff, sonst ließe sich die Seite nicht mehr schieben.
    if (e.pointerType !== "mouse" && !ziel.closest("[data-griff]")) return;
    const k = e.currentTarget.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY;
    let z: Zug | null = null, x = x0, y = y0, rolle = 0;
    const rechne = () => {
      let sp = z?.sp ?? spalteVon(s), vor = z?.vor ?? null;
      for (const el of ref.current?.querySelectorAll<HTMLElement>("[data-spalte]") ?? []) {
        const r = el.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
        sp = el.dataset.spalte!;
        vor = null;
        for (const c of el.querySelectorAll<HTMLElement>("[data-karte]")) {
          if (c.dataset.karte === s.id) continue;
          const cr = c.getBoundingClientRect();
          if (y < cr.top + cr.height / 2) { vor = c.dataset.karte!; break; }
        }
      }
      z = { id: s.id, x, y, dx: x0 - k.left, dy: y0 - k.top, b: k.width, sp, vor };
      setZug(z);
    };
    const roll = () => {
      const v = y < 80 ? -9 : y > window.innerHeight - 120 ? 9 : 0;
      if (v && z) { window.scrollBy(0, v); rechne(); }
      rolle = requestAnimationFrame(roll);
    };
    const bewege = (ev: PointerEvent) => {
      x = ev.clientX;
      y = ev.clientY;
      if (!z) {
        if (Math.hypot(x - x0, y - y0) < 6) return;
        gezogen.current = true;
        setOffen(null);
        document.body.classList.add("gw-zieht");
        rolle = requestAnimationFrame(roll);
      }
      rechne();
    };
    const ende = (gilt: boolean) => {
      window.removeEventListener("pointermove", bewege);
      window.removeEventListener("pointerup", los);
      window.removeEventListener("pointercancel", ab);
      window.removeEventListener("keydown", taste);
      cancelAnimationFrame(rolle);
      document.body.classList.remove("gw-zieht");
      if (z && gilt) {
        const neu = versetzt(schritte, s.id, z.sp, z.vor, heute);
        if (neu.some((n, i) => n.id !== schritte[i].id) || z.sp !== spalteVon(s)) {
          setSchritte(neu, z.sp !== spalteVon(s) ? `${s.text}: ${oft(neu.find((n) => n.id === s.id)!)}` : undefined);
        }
      }
      setZug(null);
    };
    const los = () => ende(true);
    const ab = () => ende(false);
    const taste = (ev: KeyboardEvent) => { if (ev.key === "Escape") ende(false); };
    window.addEventListener("pointermove", bewege);
    window.addEventListener("pointerup", los);
    window.addEventListener("pointercancel", ab);
    window.addEventListener("keydown", taste);
  };

  const setS = (id: string, teil: Partial<PlanSchritt>, mitWas = false) => {
    const neu = schritte.map((s) => (s.id === id ? { ...s, ...teil } : s));
    const s = neu.find((x) => x.id === id)!;
    setSchritte(neu, mitWas ? `${s.text}: ${oft(s)}` : undefined);
  };
  const entferne = (s: PlanSchritt) => { setOffen(null); setSchritte(schritte.filter((x) => x.id !== s.id), `${s.text} entfernt`); };

  const blatt = (s: PlanSchritt) => (
    <div className={p.blatt} data-blatt="">
      <Input value={s.text} maxLength={PUNKT_MAX} aria-label="Schritt" onChange={(e) => setS(s.id, { text: e.target.value })} onPressEnter={() => setOffen(null)} />
      <Input.TextArea autoSize={{ minRows: 2 }} maxLength={NOTIZ_MAX} value={s.hinweis} placeholder="So geht’s" aria-label="So geht’s" onChange={(e) => setS(s.id, { hinweis: e.target.value })} />
      <Pillen
        monate={s.monate} name="Wie oft" abwaehlbar={s.stunden !== null}
        setMonate={(monate) => setS(s.id, { monate, anlass: null, seit: heute }, true)}
      />
      <div className={p.pillen} role="radiogroup" aria-label="Oder beim Einsatz">
        {ANLAESSE.map((a) => <button key={a} type="button" role="radio" aria-checked={s.anlass === a} onClick={() => s.anlass !== a && setS(s.id, { monate: null, stunden: null, anlass: a, seit: heute }, true)}>{ANLASS_NAME[a]}</button>)}
      </div>
      {(mitStunden || s.stunden !== null) && !s.anlass && (
        <InputNumber
          min={1} max={100_000} precision={0} prefix="Alle" suffix="Betriebsstunden" aria-label="Alle … Betriebsstunden" style={{ width: "100%" }}
          value={s.stunden} onChange={(h) => (h || s.monate) && setS(s.id, { stunden: h || null, seit: heute })}
        />
      )}
      <div className={p.paar}>
        <Button type="text" icon={<Icons8Ikone name="trash" groesse={16} />} onClick={() => entferne(s)}>Entfernen</Button>
        <Button onClick={() => setOffen(null)}>Fertig</Button>
      </div>
    </div>
  );

  const karte = (s: PlanSchritt) => {
    const weg = aus?.has(s.id);
    const zusatz = [s.monate && s.stunden ? `oder alle ${s.stunden} Betriebsstunden` : !s.monate && s.stunden ? `Alle ${s.stunden} h` : null, hinweis?.(s.id) ?? null].filter(Boolean).join("\n");
    return (
      <li
        key={s.id} className={p.karte} data-karte={s.id} data-weg={weg || undefined} data-zug={zug?.id === s.id || undefined}
        data-blass={(dann && !dann.has(s.id)) || undefined} onPointerDown={(e) => nimm(e, s)}
      >
        {!eigen(s) ? (
          <button type="button" className={p.kopf} role="switch" aria-checked={!weg} onClick={() => kipp?.(s.id)}>
            <span className={p.name}>{s.text}{zusatz && <small>{zusatz}</small>}</span>
            <span className={p.haken}>{!weg && <Icons8Ikone name="checkmark" groesse={14} />}</span>
          </button>
        ) : offen === s.id ? blatt(s) : (
          <div className={p.kopf}>
            <button type="button" className={p.name} onClick={() => !gezogen.current && setOffen(s.id)}>
              {s.text}
              {(s.hinweis || zusatz || kipp) && <small>{[s.hinweis, zusatz, kipp ? "Nur hier" : null].filter(Boolean).join("\n")}</small>}
            </button>
            <span className={p.griff} data-griff="" aria-hidden />
          </div>
        )}
      </li>
    );
  };

  return (
    <div className={p.tafelGanz} ref={ref}>
      {jahr.length > 0 && (
        <div className={p.jahr} role="group" aria-label="Termine im Jahr">
          {jahr.map((t, i) => (
            <button key={t.titel} type="button" aria-pressed={i === gewaehlt} onClick={() => setAuf(i === gewaehlt ? null : i)}>
              <Stapel schritte={t.schritte} />
              <strong>{t.titel}</strong>
              <small>{t.schritte.length} {zahlwort(t.schritte.length, "Schritt", "Schritte")}</small>
            </button>
          ))}
        </div>
      )}
      <div className={p.tafel}>
        {spalten.map((sp) => (
          <section key={sp} className={p.spalte} data-spalte={sp} data-takt={farbeVon(monateVon(sp))} data-ziel={zug?.sp === sp || undefined} aria-label={spaltenName(sp)}>
            <h3>{spaltenName(sp)}</h3>
            <ul>{sicht.filter((s) => spalteVon(s) === sp).map(karte)}</ul>
            <Dazu platz={platz} spalte={spaltenName(sp)} dazu={(text) => setSchritte([...schritte, { id: randomId(), text, hinweis: "", ...taktIn(sp, null), seit: heute }])} />
          </section>
        ))}
      </div>
      {weitere.length > 0 && (
        <div className={p.chips} role="group" aria-label="Weitere Spalten">
          {weitere.map((sp) => <button key={sp} type="button" onClick={() => setMehr([...mehr, sp])}><Icons8Ikone name="plus" groesse={16} />{spaltenName(sp)}</button>)}
        </div>
      )}
      {zug && createPortal(
        <div className={p.geist} style={{ width: zug.b, transform: `translate(${zug.x - zug.dx}px,${zug.y - zug.dy}px) rotate(1.5deg)` }}>{schritte.find((s) => s.id === zug.id)?.text}</div>,
        document.body,
      )}
    </div>
  );
}

function Dazu({ platz, spalte, dazu }: { platz: string; spalte: string; dazu: (t: string) => void }) {
  const [t, setT] = useState("");
  const fertig = () => {
    if (!t.trim()) return;
    dazu(t.trim());
    setT("");
  };
  return (
    <label className={p.dazu}>
      <Icons8Ikone name="plus" groesse={16} />
      <input value={t} maxLength={PUNKT_MAX} placeholder={platz} aria-label={`${platz}, ${spalte}`} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === "Enter" && fertig()} onBlur={fertig} />
    </label>
  );
}
