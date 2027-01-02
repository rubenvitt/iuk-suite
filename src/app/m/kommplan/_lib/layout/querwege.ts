import { MINDEST, QUER } from "./masse";
import type { EinheitL, Elemente, KarteL, Strecke } from "./typen";

/**
 * DER WEG EINER QUERVERBINDUNG (IDA-556): rechtwinklig vom Sechseck der einen zur Karte der anderen Stelle, NACH dem
 * Packen — die Gliederung rückt für sie nicht. Gesucht wird auf einem Gitter aus Bahnen neben den Kästen (A*). Kästen
 * sind gesperrt; Länge, Knicke und Kreuzungen kosten, ein Lauf auf oder dicht neben einer anderen Linie sehr viel.
 */
export interface QuerAuftrag { netz: string; x: number; y: number; ziel: KarteL }

const KOSTEN = { knick: 8, kreuzung: 6, nebenher: 60, dicht: 0.5 } as const;
/** Überschätzt den Restweg mit Absicht: gemessen an 118 Stellen 22 statt 128 ms je Zeichnung, der Weg wird kaum länger. */
const ZUG = 1.3;
/** Die erste Bahn liegt genau auf `bahnen[0]`, die Sperre knapp darunter. */
const SPERRE = QUER.bahnen[0] - 0.01;
/**
 * `zellen`: so groß darf das Gitter werden; `schritte`: so viele Knoten besuchen alle Wege einer Zeichnung ZUSAMMEN. Die
 * Felder der Suche gibt es einmal je Zeichnung, und geleert wird nur, was ein Weg berührt hat: so kostet auch das
 * Einrichten je Verbindung nichts, was das Budget nicht zählt. Die Zahl der Verbindungen deckelt das Schema. Die
 * Druckrouten rechnen synchron auf dem einen Node-Thread. Darüber läuft die Linie gerade durch: unschön, aber nie still weg.
 */
export const QUER_AUFWAND = { zellen: 1_500_000, schritte: 1_500_000 } as const;

const aufsteigend = (werte: number[]) => Float64Array.from(werte).sort().filter((v, i, a) => i === 0 || v - a[i - 1] > 1e-6);
/** Erster Index mit `a[i] >= v`. */
function ab(a: Float64Array, v: number): number {
  let l = 0, r = a.length;
  while (l < r) { const m = (l + r) >> 1; if (a[m] < v) l = m + 1; else r = m; }
  return l;
}

/** Ankerpunkte an der Karte: Seitenkanten und Oberkante, jeweils abseits der Stellen, an denen die Gliederung andockt. */
function anker(k: KarteL): { x: number; y: number; dx: number; dy: number }[] {
  const ys = [...new Set([k.kopfHoehe / 4, (k.kopfHoehe * 3) / 4, k.hoehe - 3])];
  return [
    ...ys.flatMap((y) => [{ x: k.x, y: k.y + y, dx: -1, dy: 0 }, { x: k.x + k.breite, y: k.y + y, dx: 1, dy: 0 }]),
    ...[0.2, 0.8].map((f) => ({ x: k.x + k.breite * f, y: k.y, dx: 0, dy: -1 })),
  ];
}

class Halde {
  private wert: number[] = [];
  private id: number[] = [];
  get leer() { return this.id.length === 0; }
  rein(w: number, n: number): void {
    let i = this.id.length;
    while (i > 0) {
      const e = (i - 1) >> 1;
      if (this.wert[e] <= w) break;
      this.wert[i] = this.wert[e]; this.id[i] = this.id[e]; i = e;
    }
    this.wert[i] = w; this.id[i] = n;
  }
  raus(): number {
    const erste = this.id[0], w = this.wert.pop()!, n = this.id.pop()!;
    const laenge = this.id.length;
    if (laenge > 0) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= laenge) break;
        if (k + 1 < laenge && this.wert[k + 1] < this.wert[k]) k++;
        if (this.wert[k] >= w) break;
        this.wert[i] = this.wert[k]; this.id[i] = this.id[k]; i = k;
      }
      this.wert[i] = w; this.id[i] = n;
    }
    return erste;
  }
}

/** Die Einheiten einer Stelle als EIN Kasten: dazwischen ist keine Bahn frei, und das Gitter bleibt klein. */
function einheitenBloecke(einheiten: readonly EinheitL[]): { x: number; y: number; breite: number; hoehe: number }[] {
  const bloecke = new Map<string, { x: number; y: number; breite: number; hoehe: number }>();
  for (const k of einheiten) {
    const b = bloecke.get(k.stelleId) ?? k;
    const x = Math.min(b.x, k.x), y = Math.min(b.y, k.y);
    bloecke.set(k.stelleId, { x, y, breite: Math.max(b.x + b.breite, k.x + k.breite) - x, hoehe: Math.max(b.y + b.hoehe, k.y + k.hoehe) - y });
  }
  return [...bloecke.values()];
}

/** Ergänzt `e.linien` um die Wege; `flaeche` samt Rand (`QUER.rand`) verlässt keiner. */
export function fuehreQuerwege(e: Elemente, flaeche: { breite: number; hoehe: number }, auftraege: readonly QuerAuftrag[], grenze: { zellen: number; schritte: number } = QUER_AUFWAND, bahnen: readonly number[] = QUER.bahnen): void {
  const kaesten = [...e.karten, ...einheitenBloecke(e.einheiten), ...e.sechsecke, ...e.abzeichen];
  const bahn = QUER.bahnen[0];
  const neben = (a: number, l: number) => bahnen.flatMap((b) => [a - b, a + l + b]);
  const aussen = (l: number) => [0.5, 2, l - 2, l - 0.5];
  const ziele = auftraege.map((a) => anker(a.ziel));
  const xs = aufsteigend([...aussen(flaeche.breite), ...kaesten.flatMap((k) => neben(k.x, k.breite)), ...auftraege.map((a) => a.x + bahn), ...ziele.flat().map((p) => p.x + p.dx * bahn)])
    .filter((x) => x > 0 && x < flaeche.breite);
  const ys = aufsteigend([...aussen(flaeche.hoehe), ...kaesten.flatMap((k) => neben(k.y, k.hoehe)), ...auftraege.map((a) => a.y), ...ziele.flat().map((p) => p.y + p.dy * bahn)])
    .filter((y) => y > 0 && y < flaeche.hoehe);
  const X = xs.length, n = X * ys.length;
  const gerade = (a: QuerAuftrag, p: { x: number; y: number }) => e.linien.push({ netz: a.netz, x1: a.x, y1: a.y, x2: p.x, y2: p.y, duenn: false, quer: "ende" });
  // Ein sehr großer Plan bekommt je Kasten nur eine Bahn: ein Viertel der Zellen.
  if (n > grenze.zellen && bahnen.length > 1) { fuehreQuerwege(e, flaeche, auftraege, grenze, bahnen.slice(0, 1)); return; }
  if (n > grenze.zellen) { auftraege.forEach((a, i) => gerade(a, ziele[i][0])); return; }

  // Kosten der Gitterkante von Knoten n nach rechts bzw. nach unten.
  const rechts = new Float64Array(n), unten = new Float64Array(n);
  for (let j = 0; j < ys.length; j++) for (let i = 0; i < X; i++) {
    rechts[j * X + i] = i + 1 < X ? xs[i + 1] - xs[i] : Infinity;
    unten[j * X + i] = j + 1 < ys.length ? ys[j + 1] - ys[j] : Infinity;
  }
  /** Belegt alle Kanten, die das OFFENE Rechteck schneiden; `f` bekommt Kosten und Länge. */
  const male = (x0: number, y0: number, x1: number, y1: number, waagerecht: boolean, f: (kosten: number, laenge: number) => number) => {
    const feld = waagerecht ? rechts : unten;
    const [iv, ib] = waagerecht ? [Math.max(0, ab(xs, x0 + 1e-6) - 1), ab(xs, x1 - 1e-6)] : [ab(xs, x0 + 1e-6), ab(xs, x1 - 1e-6)];
    const [jv, jb] = waagerecht ? [ab(ys, y0 + 1e-6), ab(ys, y1 - 1e-6)] : [Math.max(0, ab(ys, y0 + 1e-6) - 1), ab(ys, y1 - 1e-6)];
    for (let j = jv; j < jb; j++) for (let i = iv; i < ib; i++) {
      const laenge = waagerecht ? (i + 1 < X ? xs[i + 1] - xs[i] : 0) : (j + 1 < ys.length ? ys[j + 1] - ys[j] : 0);
      feld[j * X + i] = f(feld[j * X + i], laenge);
    }
  };
  for (const k of kaesten) for (const w of [true, false]) {
    male(k.x - SPERRE, k.y - SPERRE, k.x + k.breite + SPERRE, k.y + k.hoehe + SPERRE, w, () => Infinity);
    const weit = QUER.bahnen[1] - 0.01; // lieber die äußere Bahn: dicht am Kasten liest sich die Linie wie dessen Rahmen
    male(k.x - weit, k.y - weit, k.x + k.breite + weit, k.y + k.hoehe + weit, w, (kosten, laenge) => kosten + laenge * KOSTEN.dicht);
  }
  const maleLinie = (l: Strecke) => {
    const waagerecht = Math.abs(l.y1 - l.y2) < 1e-4, d = MINDEST.linie;
    const [x0, x1] = [Math.min(l.x1, l.x2), Math.max(l.x1, l.x2)], [y0, y1] = [Math.min(l.y1, l.y2), Math.max(l.y1, l.y2)];
    male(x0 - d, y0 - d, x1 + d, y1 + d, waagerecht, (k, laenge) => k + KOSTEN.nebenher + laenge * KOSTEN.nebenher);
    // Quer dazu: einmal je Kreuzung — die Kante, in der die Linie liegt.
    male(x0 - (waagerecht ? 1e-3 : 2e-6), y0 - (waagerecht ? 2e-6 : 1e-3), x1 + (waagerecht ? 1e-3 : 2e-6), y1 + (waagerecht ? 2e-6 : 1e-3), !waagerecht, (k) => k + KOSTEN.kreuzung);
  };
  e.linien.forEach(maleLinie);

  let schritte = grenze.schritte;
  // Zustand = Knoten × Richtung (0 waagerecht, 1 senkrecht), sonst ließen sich Knicke nicht zählen.
  const kosten = new Float64Array(n * 2).fill(Infinity), her = new Int32Array(n * 2).fill(-1), fertig = new Uint8Array(n * 2);
  let beruehrt: number[] = [];
  const belegt = new Set<string>();
  auftraege.forEach((a, nr) => {
    if (schritte <= 0) { gerade(a, ziele[nr][0]); return; }
    for (const s of beruehrt) { kosten[s] = Infinity; her[s] = -1; fertig[s] = 0; }
    beruehrt = [];
    const frei = ziele[nr].filter((p) => !belegt.has(`${p.x}|${p.y}`));
    const enden = new Map<number, { x: number; y: number; dx: number }>();
    for (const p of frei.length > 0 ? frei : ziele[nr]) {
      const i = ab(xs, p.x + p.dx * bahn - 1e-5), j = ab(ys, p.y + p.dy * bahn - 1e-5);
      if (i < X && j < ys.length) enden.set(j * X + i, p);
    }
    const z = a.ziel;
    const schaetze = (i: number, j: number) =>
      ZUG * (Math.max(0, z.x - bahn - xs[i], xs[i] - z.x - z.breite - bahn) + Math.max(0, z.y - bahn - ys[j], ys[j] - z.y - z.hoehe - bahn));
    const halde = new Halde();
    const start = (ab(ys, a.y - 1e-5) * X + ab(xs, a.x + bahn - 1e-5)) * 2;
    kosten[start] = 0;
    beruehrt.push(start);
    halde.rein(0, start);
    let ende = -1, endKosten = Infinity;
    while (!halde.leer && schritte > 0) {
      const s = halde.raus();
      if (fertig[s]) continue;
      fertig[s] = 1; schritte--;
      const knoten = s >> 1, richtung = s & 1, i = knoten % X, j = (knoten - i) / X;
      if (kosten[s] + schaetze(i, j) >= endKosten) break;
      const p = enden.get(knoten);
      if (p) {
        const k = kosten[s] + (richtung === (p.dx === 0 ? 1 : 0) ? 0 : KOSTEN.knick);
        if (k < endKosten) { endKosten = k; ende = s; }
      }
      const geh = (zu: number, kante: number, r: number, ni: number, nj: number) => {
        const k = kosten[s] + kante + (r === richtung ? 0 : KOSTEN.knick);
        const t = zu * 2 + r;
        if (k < kosten[t]) { if (kosten[t] === Infinity) beruehrt.push(t); kosten[t] = k; her[t] = s; halde.rein(k + schaetze(ni, nj), t); }
      };
      if (i + 1 < X) geh(knoten + 1, rechts[knoten], 0, i + 1, j);
      if (i > 0) geh(knoten - 1, rechts[knoten - 1], 0, i - 1, j);
      if (j + 1 < ys.length) geh(knoten + X, unten[knoten], 1, i, j + 1);
      if (j > 0) geh(knoten - X, unten[knoten - X], 1, i, j - 1);
    }
    if (ende < 0) { gerade(a, ziele[nr][0]); return; }
    const ziel = enden.get(ende >> 1)!;
    belegt.add(`${ziel.x}|${ziel.y}`);
    const punkte: [number, number][] = [[ziel.x, ziel.y]];
    for (let s = ende; s >= 0; s = her[s]) { const i = (s >> 1) % X; punkte.push([xs[i], ys[((s >> 1) - i) / X]]); }
    punkte.push([a.x, a.y]);
    punkte.reverse();
    const ecken = punkte.filter(([x, y], i) => {
      const v = punkte[i - 1], h = punkte[i + 1];
      return !v || !h || !((Math.abs(v[0] - x) < 1e-5 && Math.abs(h[0] - x) < 1e-5) || (Math.abs(v[1] - y) < 1e-5 && Math.abs(h[1] - y) < 1e-5));
    });
    const weg = ecken.slice(1).map(([x2, y2], i): Strecke =>
      ({ netz: a.netz, x1: ecken[i][0], y1: ecken[i][1], x2, y2, duenn: false, quer: i === ecken.length - 2 ? "ende" : "weg" }));
    weg.forEach(maleLinie);
    e.linien.push(...weg);
  });
}
