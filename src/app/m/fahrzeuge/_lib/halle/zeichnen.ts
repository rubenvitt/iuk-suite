/**
 * DAS ZEICHNEN AM GRUNDRISS (IDA-497), ohne Bildschirm: einrasten, vergrößern, Tore und Türen auf die Wand setzen,
 * Inhalt mitnehmen, duplizieren und die Startvorlage. Der Editor (`PlanEditor.tsx`) rechnet nichts davon selbst.
 *
 * Alles in Zentimetern. Beim Zeichnen darf ein Teil links oder über dem Ursprung liegen, `schneideZu` rückt es beim
 * Speichern zurecht.
 */
import { aufRaster, istOeffnung, TEIL_MAX, TEIL_MIN, type PlanTeil, type TeilArt } from "./regeln";

export interface Punkt { x: number; y: number }
export type Rechteck = Pick<PlanTeil, "x" | "y" | "breite" | "laenge">;
/** Eine Hilfslinie: `x` = senkrecht bei `wert`, von `von` bis `bis`. */
export interface Hilfslinie { achse: "x" | "y"; wert: number; von: number; bis: number }
export interface Gefangen { r: Rechteck; linien: Hilfslinie[] }
/** Himmelsrichtungen des Griffs, „no“ = rechts oben. */
export const GRIFFE = ["nw", "n", "no", "o", "so", "s", "sw", "w"] as const;
export type Griff = (typeof GRIFFE)[number];

/** Stärke einer Wand und damit eines Tors, einer Tür, eines Fensters. */
export const WAND = 30;

export const START: Record<TeilArt, { breite: number; laenge: number }> = {
  halle: { breite: 1500, laenge: 1000 }, raum: { breite: 500, laenge: 400 }, saeule: { breite: 40, laenge: 40 }, einrichtung: { breite: 200, laenge: 60 },
  platz: { breite: 400, laenge: 700 }, tor: { breite: 400, laenge: WAND }, tuer: { breite: 100, laenge: WAND }, fenster: { breite: 150, laenge: WAND },
};

const zwischen = (wert: number, min: number, max: number): number => Math.min(max, Math.max(min, wert));
export const mitte = (r: Rechteck): Punkt => ({ x: r.x + r.breite / 2, y: r.y + r.laenge / 2 });
const enthaelt = (r: Rechteck, p: Punkt, luft = 0): boolean => p.x >= r.x - luft && p.x <= r.x + r.breite + luft && p.y >= r.y - luft && p.y <= r.y + r.laenge + luft;
const ueberlappt = (a: Rechteck, b: Rechteck): boolean => a.x < b.x + b.breite && b.x < a.x + a.breite && a.y < b.y + b.laenge && b.y < a.y + a.laenge;

/** Anfang, Mitte und Ende eines Rechtecks auf einer Achse. */
const kanten = (r: Rechteck, achse: "x" | "y"): [number, number, number] => {
  const [von, mass] = achse === "x" ? [r.x, r.breite] : [r.y, r.laenge];
  return [von, von + mass / 2, von + mass];
};

/** Der kleinste Weg, der eine eigene Kante auf eine fremde bringt; Mitte rastet nur auf Mitte. */
function naechste(eigene: { wert: number; mitte: boolean }[], andere: readonly Rechteck[], achse: "x" | "y", toleranz: number): { weg: number; wert: number } | null {
  let best: { weg: number; wert: number } | null = null;
  for (const a of andere) {
    kanten(a, achse).forEach((wert, i) => {
      for (const e of eigene) {
        if (e.mitte !== (i === 1)) continue;
        const weg = wert - e.wert;
        if (Math.abs(weg) <= toleranz && (!best || Math.abs(weg) < Math.abs(best.weg))) best = { weg, wert };
      }
    });
  }
  return best;
}

/** Alle Teile, die auf dieser Kante liegen, spannen die Hilfslinie auf. */
function linie(achse: "x" | "y", wert: number, r: Rechteck, andere: readonly Rechteck[]): Hilfslinie {
  const quer = achse === "x" ? "y" : "x";
  const beteiligt = [r, ...andere.filter((a) => kanten(a, achse).includes(wert))].flatMap((a) => kanten(a, quer));
  return { achse, wert, von: Math.min(...beteiligt), bis: Math.max(...beteiligt) };
}

const gerundet = (r: Rechteck): Rechteck => ({ x: Math.round(r.x), y: Math.round(r.y), breite: Math.round(r.breite), laenge: Math.round(r.laenge) });

/** Beim Schieben: rastet an Kanten und Mitten der anderen Teile ein, sonst auf 10 cm. */
export function fangeOrt(r: Rechteck, andere: readonly Rechteck[], toleranz: number): Gefangen {
  const eigene = (achse: "x" | "y") => kanten(r, achse).map((wert, i) => ({ wert, mitte: i === 1 }));
  const [fx, fy] = [naechste(eigene("x"), andere, "x", toleranz), naechste(eigene("y"), andere, "y", toleranz)];
  const neu = gerundet({ ...r, x: fx ? r.x + fx.weg : aufRaster(r.x), y: fy ? r.y + fy.weg : aufRaster(r.y) });
  return { r: neu, linien: [...(fx ? [linie("x", fx.wert, neu, andere)] : []), ...(fy ? [linie("y", fy.wert, neu, andere)] : [])] };
}

/** Beim Aufziehen: ein Punkt rastet an Kanten ein, sonst auf 10 cm. */
export function fangePunkt(p: Punkt, andere: readonly Rechteck[], toleranz: number): Punkt {
  const [fx, fy] = [naechste([{ wert: p.x, mitte: false }], andere, "x", toleranz), naechste([{ wert: p.y, mitte: false }], andere, "y", toleranz)];
  return { x: Math.round(fx ? fx.wert : aufRaster(p.x)), y: Math.round(fy ? fy.wert : aufRaster(p.y)) };
}

/** Zieht einen Griff an die Stelle `p`; die Gegenseite bleibt stehen, die gezogene Kante rastet ein. */
export function fangeGriff(r: Rechteck, griff: Griff, p: Punkt, andere: readonly Rechteck[], toleranz: number): Gefangen {
  let [x1, x2, y1, y2] = [r.x, r.x + r.breite, r.y, r.y + r.laenge];
  const linien: { achse: "x" | "y"; wert: number }[] = [];
  const fang = (achse: "x" | "y", wert: number): number => {
    const f = naechste([{ wert, mitte: false }], andere, achse, toleranz);
    if (f) linien.push({ achse, wert: f.wert });
    return f ? f.wert : aufRaster(wert);
  };
  if (griff.includes("w")) x1 = zwischen(fang("x", p.x), x2 - TEIL_MAX, x2 - TEIL_MIN);
  if (griff.includes("o")) x2 = zwischen(fang("x", p.x), x1 + TEIL_MIN, x1 + TEIL_MAX);
  if (griff.startsWith("n")) y1 = zwischen(fang("y", p.y), y2 - TEIL_MAX, y2 - TEIL_MIN);
  if (griff.startsWith("s")) y2 = zwischen(fang("y", p.y), y1 + TEIL_MIN, y1 + TEIL_MAX);
  const neu = gerundet({ x: x1, y: y1, breite: x2 - x1, laenge: y2 - y1 });
  return { r: neu, linien: linien.map((l) => linie(l.achse, l.wert, neu, andere)) };
}

/** Das Rechteck zwischen zwei Ecken, mindestens so groß wie das kleinste Teil. */
export const zwischenEcken = (a: Punkt, b: Punkt): Rechteck => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), breite: zwischen(Math.abs(a.x - b.x), TEIL_MIN, TEIL_MAX), laenge: zwischen(Math.abs(a.y - b.y), TEIL_MIN, TEIL_MAX),
});

/** Um die eigene Mitte um 90 Grad. */
export function drehe<T extends Rechteck>(t: T): T {
  const m = mitte(t);
  return { ...t, x: Math.round(m.x - t.laenge / 2), y: Math.round(m.y - t.breite / 2), breite: t.laenge, laenge: t.breite };
}

/* ---------- Wände ---------- */

const hatWaende = (t: PlanTeil): boolean => t.art === "halle" || t.art === "raum";
export const hatWand = (teile: readonly PlanTeil[]): boolean => teile.some(hatWaende);
/** Die Länge einer Öffnung entlang der Wand. */
export const oeffnungsLaenge = (r: Rechteck): number => Math.max(r.breite, r.laenge);

/**
 * Setzt ein Tor, eine Tür oder ein Fenster auf die Wand, die `p` am nächsten liegt, quer oder längs wie die Wand.
 * Entlang der Wand rastet es auf die Mitte eines Stellplatzes ein, sonst auf 10 cm. `null` ohne jede Wand.
 */
export function aufWand(p: Punkt, laenge: number, teile: readonly PlanTeil[], toleranz: number): Rechteck | null {
  let best: { abstand: number; waagerecht: boolean; wand: number; von: number; bis: number } | null = null;
  for (const t of teile.filter(hatWaende)) {
    for (const w of [
      { waagerecht: true, wand: t.y, von: t.x, bis: t.x + t.breite }, { waagerecht: true, wand: t.y + t.laenge, von: t.x, bis: t.x + t.breite },
      { waagerecht: false, wand: t.x, von: t.y, bis: t.y + t.laenge }, { waagerecht: false, wand: t.x + t.breite, von: t.y, bis: t.y + t.laenge },
    ]) {
      const [entlang, quer] = w.waagerecht ? [p.x, p.y] : [p.y, p.x];
      const abstand = Math.hypot(quer - w.wand, entlang - zwischen(entlang, w.von, w.bis));
      if (!best || abstand < best.abstand) best = { ...w, abstand };
    }
  }
  if (!best) return null;
  const mass = Math.min(laenge, best.bis - best.von);
  const wunsch = best.waagerecht ? p.x : p.y;
  const plaetze = teile.filter((t) => t.art === "platz").map((t) => (best!.waagerecht ? mitte(t).x : mitte(t).y)).filter((m) => Math.abs(m - wunsch) <= toleranz);
  const ziel = plaetze.sort((a, b) => Math.abs(a - wunsch) - Math.abs(b - wunsch))[0];
  const start = zwischen(ziel !== undefined ? ziel - mass / 2 : aufRaster(wunsch - mass / 2), best.von, best.bis - mass);
  const quer = best.wand - WAND / 2;
  return gerundet(best.waagerecht ? { x: start, y: quer, breite: mass, laenge: WAND } : { x: quer, y: start, breite: WAND, laenge: mass });
}

/** Zu welcher Seite eine Tür aufschlägt: in einen Raum, sonst in die Halle. */
export function aufschlag(t: Rechteck, teile: readonly PlanTeil[]): "n" | "o" | "s" | "w" {
  const m = mitte(t);
  const seiten = t.breite >= t.laenge
    ? ([["s", { x: m.x, y: m.y + 40 }], ["n", { x: m.x, y: m.y - 40 }]] as const)
    : ([["o", { x: m.x + 40, y: m.y }], ["w", { x: m.x - 40, y: m.y }]] as const);
  for (const art of ["raum", "halle"] as const) {
    const treffer = seiten.find(([, p]) => teile.some((x) => x.art === art && enthaelt(x, p)));
    if (treffer) return treffer[0];
  }
  return seiten[0][0];
}

const GEGENUEBER = { n: "s", s: "n", o: "w", w: "o" } as const;
/** Wohin die Tür aufschlägt und an welchem Ende sie angeschlagen ist; sonst links, an senkrechten Wänden oben. */
export function tuerStellung(t: PlanTeil, teile: readonly PlanTeil[]): { seite: "n" | "o" | "s" | "w"; anderesEnde: boolean } {
  const [seite, d] = [aufschlag(t, teile), t.drehung ?? 0];
  return { seite: d & 2 ? GEGENUEBER[seite] : seite, anderesEnde: (d & 1) === 1 };
}
/** Die nächste der vier Stellungen; nach der vierten wieder die erste. Die Tür bleibt in ihrer Wand. */
export const dreheTuer = (t: PlanTeil): PlanTeil => ({ ...t, drehung: ((t.drehung ?? 0) + 1) % 4 });

/** Was in einer Halle oder einem Raum steht (samt Toren und Türen in der Wand) und beim Schieben mitkommt. */
export function inhaltVon(t: PlanTeil, teile: readonly PlanTeil[]): string[] {
  if (!hatWaende(t)) return [];
  return teile.filter((x) => x.id !== t.id && x.art !== "halle" && !(t.art === "raum" && x.art === "raum") && enthaelt(t, mitte(x), istOeffnung(x.art) ? WAND : 0)).map((x) => x.id);
}

/** Zieht jemand eine Wand, kommen ihre Tore, Türen und Fenster mit. */
export function zieheWand(alt: PlanTeil, neu: Rechteck, teile: readonly PlanTeil[]): PlanTeil[] {
  if (!hatWaende(alt)) return [...teile];
  const nah = (a: number, b: number) => Math.abs(a - b) <= WAND + 20;
  return teile.map((t) => {
    if (!istOeffnung(t.art) || !enthaelt(alt, mitte(t), WAND + 20)) return t;
    const m = mitte(t);
    const quer = t.breite >= t.laenge;
    if (quer && nah(m.y, alt.y)) return { ...t, y: t.y + neu.y - alt.y };
    if (quer && nah(m.y, alt.y + alt.laenge)) return { ...t, y: t.y + neu.y + neu.laenge - alt.y - alt.laenge };
    if (!quer && nah(m.x, alt.x)) return { ...t, x: t.x + neu.x - alt.x };
    if (!quer && nah(m.x, alt.x + alt.breite)) return { ...t, x: t.x + neu.x + neu.breite - alt.x - alt.breite };
    return t;
  });
}

/* ---------- Neue Teile ---------- */

const NAMEN: Partial<Record<TeilArt, string>> = { halle: "Halle", raum: "Raum", platz: "Platz", tor: "Tor" };

/** „Platz 6“, ohne einen vergebenen zu treffen. Säulen, Türen und Fenster heißen nicht. */
export function neuerName(art: TeilArt, teile: readonly PlanTeil[]): string {
  if (art === "einrichtung") return "Regal";
  const wort = NAMEN[art];
  if (!wort) return "";
  const vergeben = new Set(teile.map((t) => t.name));
  let n = teile.filter((t) => t.art === art).length + 1;
  while (vergeben.has(`${wort} ${n}`)) n++;
  return `${wort} ${n}`;
}

export const neuesTeil = (id: string, art: TeilArt, r: Rechteck, teile: readonly PlanTeil[]): PlanTeil =>
  ({ id, art, name: neuerName(art, teile), ...gerundet(r), hoehe: null, fahrzeugId: null });

/** Dasselbe Teil daneben: rechts, links, darunter, darüber — die erste freie Seite, möglichst in derselben Halle. */
export function dupliziere(id: string, t: PlanTeil, teile: readonly PlanTeil[]): PlanTeil {
  const luft = t.art === "platz" ? 30 : 0;
  const quer = { x: t.breite + luft, y: 0 };
  const hoch = { x: 0, y: t.laenge + luft };
  const wege = [quer, { x: -quer.x, y: 0 }, hoch, { x: 0, y: -hoch.y }].filter((w) => !istOeffnung(t.art) || (t.breite >= t.laenge ? w.y === 0 : w.x === 0));
  const orte = wege.map((w) => ({ ...t, x: t.x + w.x, y: t.y + w.y }));
  const frei = orte.filter((r) => !teile.some((x) => x.art === t.art && ueberlappt(x, r)));
  const drin = (r: Rechteck) => teile.some((x) => x.art === "halle" && x.id !== t.id && enthaelt(x, mitte(r), istOeffnung(t.art) ? WAND : 0));
  const ort = frei.find(drin) ?? frei[0] ?? orte[0];
  return { ...ort, id, name: t.art === "einrichtung" ? t.name : neuerName(t.art, teile), fahrzeugId: null };
}

/* ---------- Startvorlage ---------- */

export interface Vorlage { breite: number; laenge: number; plaetze: number; tore: boolean }
/** Unter 2,5 m ist kein Stellplatz. */
export const plaetzeHoechstens = (breite: number): number => Math.max(0, Math.floor((breite - 60) / 280));

/** Eine Halle mit Stellplätzen nebeneinander an der unteren Wand, auf Wunsch mit einem Tor davor. */
export function ausVorlage(v: Vorlage, id: () => string): PlanTeil[] {
  const leer = { hoehe: null, fahrzeugId: null };
  const n = Math.min(v.plaetze, plaetzeHoechstens(v.breite));
  const feld = n > 0 ? (v.breite - 60) / n : 0;
  const breite = Math.min(500, Math.floor((feld - 30) / 10) * 10);
  const laenge = zwischen(aufRaster(v.laenge - 150), TEIL_MIN, 800);
  const teile: PlanTeil[] = [{ id: id(), art: "halle", name: "", x: 0, y: 0, breite: v.breite, laenge: v.laenge, ...leer }];
  for (let i = 0; i < n; i++) {
    const m = 30 + feld * (i + 0.5);
    teile.push({ id: id(), art: "platz", name: `Platz ${i + 1}`, x: Math.round(m - breite / 2), y: v.laenge - laenge - 50, breite, laenge, ...leer });
    if (v.tore) teile.push({ id: id(), art: "tor", name: `Tor ${i + 1}`, x: Math.round(m - breite / 2), y: v.laenge - WAND / 2, breite, laenge: WAND, ...leer });
  }
  return teile;
}
