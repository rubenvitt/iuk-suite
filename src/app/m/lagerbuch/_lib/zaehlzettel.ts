/**
 * IDA-485 — DER ZÄHLZETTEL VOM PAPIER: Helfer zählen eine Einheit auf einem leeren Blatt, die
 * Verwaltung tippt das Blatt ab und gleicht es mit dem Soll der Einheit ab.
 *
 * KEIN "use client", kein antd, kein Icon: die Insel `ZaehlzettelErfassung` rechnet hiermit, und
 * die Action prüft dieselben Änderungen (Falle 6/7, `CLAUDE.md`).
 *
 * Der Abgleich läuft JE ARTIKEL, nicht je Fach: auf dem Blatt steht „Kompresse 10x10: 30", nicht
 * „Fach 2: 20, Fach 5: 10". Liegt ein Artikel in mehreren Fächern, wählt die Verwaltung das Fach,
 * dessen Soll sich ändert; vorgeschlagen ist das mit dem größten Soll.
 */

export type ZzArtikel = { id: string; name: string; einheit: string; kategorie: string | null };
export type ZzPosition = { id: string; artikelId: string; fachLabel: string; soll: number };
export type ZzFahrzeug = {
  id: string;
  name: string;
  kennung: string | null;
  /** Nur lebende Positionen, keine Grabsteine. */
  positionen: ZzPosition[];
  /** Fächer aus Fachplan und Soll, im Laufweg. */
  faecher: string[];
};
export type ZaehlzettelDaten = {
  fahrzeuge: ZzFahrzeug[];
  artikel: ZzArtikel[];
  kategorien: string[];
};

/** Eine abgetippte Zeile. `artikelId: null` = steht nicht im Artikelstamm, `text` trägt das Wort vom Blatt. */
export type ZzZeile = { id: string; artikelId: string | null; text: string; anzahl: number };
export type NeuerArtikel = { name: string; einheit: string; kategorie: string | null };
export type Wahl = "ja" | "nein";

export type Erfassung = {
  /** Neueste zuerst. */
  zeilen: ZzZeile[];
  /** Fallschlüssel → Entscheidung. Fehlt = offen. */
  wahl: Record<string, Wahl>;
  /** Fallschlüssel eines neuen Artikels → Angaben zum Anlegen. */
  neu: Record<string, NeuerArtikel>;
  /** Normalisierter Text vom Blatt → vorhandener Artikel („Gibt es schon als …"). */
  zuordnung: Record<string, string>;
  /** „Andere Anzahl": Fallschlüssel → Soll-Position. „Aufs Fahrzeug"/„Neu": Fallschlüssel → Fach. */
  ziel: Record<string, string>;
};

export function leereErfassung(): Erfassung {
  return { zeilen: [], wahl: {}, neu: {}, zuordnung: {}, ziel: {} };
}

// ---------------------------------------------------------------- Ähnlichkeit

const GROESSE: Record<string, string> = { k: "klein", m: "mittel", g: "gross" };

/** Klein, ohne Umlaute und Satzzeichen, mit den Schreibweisen, die auf Zählzetteln vorkommen. */
export function norm(s: string): string {
  return s.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/×/g, "x").replace(/(\d),(\d)/g, "$1.$2").replace(/(\d)\s*x\s*(\d)/g, "$1x$2")
    .replace(/\b(erw|erwachsene?)\b/g, "erw").replace(/\b(kind|kinder)\b/g, "kind")
    .replace(/\bgr\b\.?/g, "").replace(/\bo2\b/g, "sauerstoff")
    .replace(/\bmundschutz\b/g, "mund nasen schutz")
    .replace(/\b(verbandpaeckchen) (k|m|g)\b/g, (_, a: string, b: string) => `${a} ${GROESSE[b]}`)
    .replace(/(\d)(ml|cm|mm|l|g)\b/g, "$1 $2").replace(/\bch(\d)/g, "ch $1")
    .replace(/[^a-z0-9.]+/g, " ").replace(/\s+/g, " ").trim();
}

const zahlen = (s: string) => (s.match(/\d+(\.\d+)?/g) ?? []).join("|");

function bigramme(s: string): Map<string, number> {
  const t = ` ${s} `;
  const m = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) {
    const b = t.slice(i, i + 2);
    m.set(b, (m.get(b) ?? 0) + 1);
  }
  return m;
}

function dice(a: string, b: string): number {
  if (a === b) return 1;
  const A = bigramme(a);
  const B = bigramme(b);
  let n = 0;
  let ta = 0;
  let tb = 0;
  A.forEach((v, k) => { ta += v; n += Math.min(v, B.get(k) ?? 0); });
  B.forEach((v) => { tb += v; });
  return (2 * n) / (ta + tb);
}

/** Ein Wort passt, wenn es gleich ist, eines das andere einleitet (ab 3 Zeichen) oder darin steht (ab 4). */
function wortPasst(w: string, x: string): boolean {
  return w === x
    || (Math.min(w.length, x.length) >= 3 && (x.startsWith(w) || w.startsWith(x)))
    || (w.length >= 4 && x.includes(w));
}

/** 0 … 1. Verschiedene Zahlen („Gr. 4" gegen „Gr. 5") drücken den Wert deutlich. */
export function aehnlich(a: string, b: string): number {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  let s = dice(na, nb);
  const wa = na.split(" ");
  const wb = nb.split(" ");
  const hin = wa.filter((w) => wb.some((x) => wortPasst(w, x))).length / wa.length;
  const rueck = wb.filter((x) => wa.some((w) => wortPasst(w, x))).length / wb.length;
  s = Math.max(s, hin === 1 ? 0.86 + 0.1 * rueck : 0.5 + 0.35 * hin);
  const za = zahlen(na);
  const zb = zahlen(nb);
  if (za && zb && za !== zb && !zb.startsWith(za)) s *= 0.55;
  if (za && !zb) s *= 0.85;
  return Math.min(s, 0.99);
}

export type Vorschlag = { artikelId: string; name: string; aufFahrzeug: boolean; schonGezaehlt: boolean };

/**
 * Die Vorschläge zum getippten Text, beste zuerst. Was auf der Einheit steht, rückt nach vorn;
 * was schon gezählt ist, ein wenig nach hinten (dieselbe Packung steht selten zweimal auf dem Blatt).
 */
export function vorschlaege(
  text: string,
  artikel: readonly ZzArtikel[],
  aufFahrzeug: ReadonlySet<string>,
  schon: ReadonlySet<string>,
  max = 6,
): Vorschlag[] {
  const t = norm(text);
  if (t.length < 2) return [];
  return artikel
    .map((a) => {
      const praefix = norm(a.name).startsWith(t) ? 0.15 : 0;
      const wert = aehnlich(text, a.name) + praefix
        + (aufFahrzeug.has(a.id) ? 0.08 : 0) - (schon.has(a.id) ? 0.05 : 0);
      return { a, wert };
    })
    .filter((x) => x.wert > 0.6)
    .sort((x, y) => y.wert - x.wert || x.a.name.localeCompare(y.a.name, "de"))
    .slice(0, max)
    .map(({ a }) => ({
      artikelId: a.id, name: a.name, aufFahrzeug: aufFahrzeug.has(a.id), schonGezaehlt: schon.has(a.id),
    }));
}

/** Der ähnlichste Artikel zu einem neuen Wort — für die vorgeschlagene Kategorie. */
export function aehnlichster(text: string, artikel: readonly ZzArtikel[]): { artikel: ZzArtikel; wert: number } | null {
  let best: { artikel: ZzArtikel; wert: number } | null = null;
  for (const a of artikel) {
    const wert = aehnlich(text, a.name);
    if (!best || wert > best.wert) best = { artikel: a, wert };
  }
  return best;
}

// ---------------------------------------------------------------- Abgleich

export type Fall =
  | { art: "neu"; key: string; text: string; gezaehlt: number }
  | { art: "anders"; key: string; artikelId: string; gezaehlt: number; soll: number; positionen: ZzPosition[] }
  | { art: "fehlt"; key: string; artikelId: string; gezaehlt: number }
  | { art: "nicht"; key: string; artikelId: string; soll: number; positionen: ZzPosition[] }
  | { art: "stimmt"; key: string; artikelId: string; gezaehlt: number };

export type FallArt = Fall["art"];

/** Der Artikel einer Zeile: gewählt, sonst über „Gibt es schon als …" zugeordnet. */
export function artikelDerZeile(e: Erfassung, z: ZzZeile): string | null {
  return z.artikelId ?? e.zuordnung[norm(z.text)] ?? null;
}

/**
 * Gezählt gegen Soll, je Artikel über alle Fächer summiert. Eine gezählte 0 heißt „nicht da" und
 * landet bei „nicht gezählt"; ein neues Wort oder ein fehlender Artikel mit 0 fällt weg.
 */
export function vergleich(e: Erfassung, positionen: readonly ZzPosition[]): Fall[] {
  const gezaehlt = new Map<string, number>();
  const texte = new Map<string, { text: string; n: number }>();
  for (const z of [...e.zeilen].reverse()) {
    const id = artikelDerZeile(e, z);
    if (id) {
      gezaehlt.set(id, (gezaehlt.get(id) ?? 0) + z.anzahl);
    } else {
      const k = norm(z.text);
      if (!k) continue;
      const t = texte.get(k) ?? { text: z.text.trim(), n: 0 };
      t.n += z.anzahl;
      texte.set(k, t);
    }
  }
  const sollJe = new Map<string, ZzPosition[]>();
  for (const p of positionen) sollJe.set(p.artikelId, [...(sollJe.get(p.artikelId) ?? []), p]);

  const aus: Fall[] = [];
  for (const [k, t] of texte) if (t.n > 0) aus.push({ art: "neu", key: `x:${k}`, text: t.text, gezaehlt: t.n });
  for (const [id, ps] of sollJe) {
    const soll = ps.reduce((s, p) => s + p.soll, 0);
    const g = gezaehlt.get(id);
    if (g === undefined || g === 0) aus.push({ art: "nicht", key: `n:${id}`, artikelId: id, soll, positionen: ps });
    else if (g !== soll) aus.push({ art: "anders", key: `a:${id}`, artikelId: id, gezaehlt: g, soll, positionen: ps });
    else aus.push({ art: "stimmt", key: `s:${id}`, artikelId: id, gezaehlt: g });
  }
  for (const [id, g] of gezaehlt) {
    if (!sollJe.has(id) && g > 0) aus.push({ art: "fehlt", key: `f:${id}`, artikelId: id, gezaehlt: g });
  }
  return aus;
}

type Anders = Extract<Fall, { art: "anders" }>;

/** Die Position, deren Soll sich ändert: gewählt, sonst die mit dem größten Soll. */
export function positionFuer(f: Anders, e: Erfassung): ZzPosition {
  const gewaehlt = f.positionen.find((p) => p.id === e.ziel[f.key]);
  if (gewaehlt) return gewaehlt;
  return [...f.positionen].sort((a, b) => b.soll - a.soll)[0]!;
}

/**
 * Das neue Soll im gewählten Fach, damit die Summe der Zählung entspricht. Reicht das Fach dafür
 * nicht (die übrigen Fächer haben schon mehr, als gezählt ist), trägt es die ganze Zählung, und die
 * übrigen Fächer werden gestrichen.
 */
export function neuesSoll(f: Anders, p: ZzPosition): { soll: number; streichen: ZzPosition[] } {
  const imFach = p.soll + f.gezaehlt - f.soll;
  if (imFach >= 1) return { soll: imFach, streichen: [] };
  return { soll: f.gezaehlt, streichen: f.positionen.filter((x) => x.id !== p.id) };
}

export type ZaehlzettelAenderung =
  | { art: "soll"; sollPositionId: string; soll: number }
  | { art: "streichen"; sollPositionId: string }
  | { art: "aufnehmen"; artikelId: string; fachLabel: string; soll: number }
  | { art: "anlegen"; name: string; einheit: string; kategorie: string | null; fachLabel: string; soll: number };

export const STANDARD_EINHEIT = "Stk.";

/** Die Angaben zu einem neuen Artikel: eingegeben, sonst das Wort vom Blatt in Stück. */
export function neuerArtikel(f: Extract<Fall, { art: "neu" }>, e: Erfassung, vorschlagKategorie: string | null = null): NeuerArtikel {
  return e.neu[f.key] ?? { name: f.text, einheit: STANDARD_EINHEIT, kategorie: vorschlagKategorie };
}

const fach = (label: string) => `Fach ${label}`;

export type Geplant = {
  key: string;
  satz: string;
  aenderungen: ZaehlzettelAenderung[];
  /** Was zum Speichern noch fehlt; leer = bereit. */
  fehlt: string | null;
};

/**
 * Aus jeder mit „ja" entschiedenen Abweichung die Sätze für die Rückfrage und die Änderungen für
 * den Server. „nein" ändert nichts und taucht hier nicht auf.
 */
export function plane(
  e: Erfassung,
  faelle: readonly Fall[],
  artikel: ReadonlyMap<string, ZzArtikel>,
): Geplant[] {
  const name = (id: string) => artikel.get(id)?.name ?? "–";
  const aus: Geplant[] = [];
  for (const f of faelle) {
    if (e.wahl[f.key] !== "ja") continue;
    switch (f.art) {
      case "anders": {
        const p = positionFuer(f, e);
        if (f.positionen.length === 1) {
          aus.push({
            key: f.key, fehlt: null,
            satz: `Soll von ${name(f.artikelId)} auf ${f.gezaehlt} ändern (bisher ${f.soll})`,
            aenderungen: [{ art: "soll", sollPositionId: p.id, soll: f.gezaehlt }],
          });
          break;
        }
        const n = neuesSoll(f, p);
        const rest = n.streichen.length
          ? `, aus ${n.streichen.map((x) => fach(x.fachLabel)).join(", ")} streichen`
          : "";
        aus.push({
          key: f.key, fehlt: null,
          satz: `Soll von ${name(f.artikelId)} in ${fach(p.fachLabel)} auf ${n.soll} ändern (bisher ${p.soll})${rest}`,
          aenderungen: [
            { art: "soll", sollPositionId: p.id, soll: n.soll },
            ...n.streichen.map((x) => ({ art: "streichen" as const, sollPositionId: x.id })),
          ],
        });
        break;
      }
      case "nicht": {
        aus.push({
          key: f.key, fehlt: null,
          satz: `${name(f.artikelId)} vom Fahrzeug streichen`,
          aenderungen: f.positionen.map((p) => ({ art: "streichen" as const, sollPositionId: p.id })),
        });
        break;
      }
      case "fehlt": {
        const ziel = e.ziel[f.key]?.trim() ?? "";
        aus.push({
          key: f.key, fehlt: ziel ? null : "Das Fach fehlt.",
          satz: `${name(f.artikelId)} in ${fach(ziel || "?")} aufs Fahrzeug, Soll ${f.gezaehlt}`,
          aenderungen: ziel ? [{ art: "aufnehmen", artikelId: f.artikelId, fachLabel: ziel, soll: f.gezaehlt }] : [],
        });
        break;
      }
      case "neu": {
        const ziel = e.ziel[f.key]?.trim() ?? "";
        const n = neuerArtikel(f, e);
        const nameNeu = n.name.trim();
        const einheit = n.einheit.trim() || STANDARD_EINHEIT;
        const kategorie = n.kategorie?.trim() || null;
        const fehlt = !nameNeu ? "Der Name fehlt." : !ziel ? "Das Fach fehlt." : null;
        aus.push({
          key: f.key, fehlt,
          satz: `Artikel ${nameNeu || f.text} anlegen (${einheit}${kategorie ? `, ${kategorie}` : ""}) `
            + `und in ${fach(ziel || "?")} aufs Fahrzeug, Soll ${f.gezaehlt}`,
          aenderungen: fehlt ? [] : [{ art: "anlegen", name: nameNeu, einheit, kategorie, fachLabel: ziel, soll: f.gezaehlt }],
        });
        break;
      }
      case "stimmt":
        break;
    }
  }
  return aus;
}

/** Die Fälle, die noch auf eine Entscheidung warten. */
export function offen(e: Erfassung, faelle: readonly Fall[]): number {
  return faelle.filter((f) => f.art !== "stimmt" && !e.wahl[f.key]).length;
}

export function mehrzahl(n: number, eins: string, viele: string): string {
  return n === 1 ? eins : viele;
}
