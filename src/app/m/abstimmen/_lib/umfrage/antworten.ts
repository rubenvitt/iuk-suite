import type { Frage } from "./fragen";

export type Antwortwert =
  | string
  | string[]
  | number
  | boolean
  | { option: string; sonstiges?: string }
  | null;

/** Pseudo-Option-ID für „Sonstiges“ bei einfach/liste. */
export const SONSTIGES = "sonstiges";

export const MAX_TEXT_KURZ = 200;
export const MAX_TEXT_LANG = 2000;

export type Pruefung =
  | { ok: true; antworten: Record<string, Antwortwert> }
  | { ok: false; fehler: Record<string, string> };

const PFLICHT = "Bitte beantworte diese Frage.";

function leer(v: unknown): boolean {
  return (
    v === undefined ||
    v === null ||
    (typeof v === "string" && v.trim() === "") ||
    (Array.isArray(v) && v.length === 0)
  );
}

function istDatum(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Prüft eine einzelne Antwort; gibt den bereinigten Wert oder einen Fehlertext. */
function pruefeEine(f: Frage, v: unknown): { wert: Antwortwert } | { fehler: string } {
  const opt = new Set((f.optionen ?? []).map((o) => o.id));
  switch (f.art) {
    case "einfach":
    case "liste": {
      if (typeof v === "string") {
        return opt.has(v) ? { wert: v } : { fehler: "Diese Auswahl gibt es nicht." };
      }
      if (typeof v === "object" && v !== null && !Array.isArray(v)) {
        const o = v as { option?: unknown; sonstiges?: unknown };
        if (o.option === SONSTIGES && f.sonstiges) {
          const t = typeof o.sonstiges === "string" ? o.sonstiges.trim() : "";
          if (t === "") return { fehler: "Bitte trage ein, was du meinst." };
          if (t.length > MAX_TEXT_KURZ) return { fehler: `Deine Antwort darf höchstens ${MAX_TEXT_KURZ} Zeichen lang sein.` };
          return { wert: { option: SONSTIGES, sonstiges: t } };
        }
        if (typeof o.option === "string" && opt.has(o.option)) return { wert: o.option };
      }
      return { fehler: "Diese Auswahl gibt es nicht." };
    }
    case "mehrfach": {
      if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
        return { fehler: "Diese Auswahl gibt es nicht." };
      }
      const ids = [...new Set(v as string[])];
      if (ids.some((x) => !opt.has(x))) return { fehler: "Diese Auswahl gibt es nicht." };
      if (f.min !== undefined && ids.length < f.min) return { fehler: `Wähle mindestens ${f.min}.` };
      if (f.max !== undefined && ids.length > f.max) return { fehler: `Wähle höchstens ${f.max}.` };
      return { wert: ids };
    }
    case "janein":
      return typeof v === "boolean" ? { wert: v } : { fehler: "Bitte wähle Ja oder Nein." };
    case "skala": {
      const bis = f.skala?.bis ?? 5;
      return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= bis
        ? { wert: v }
        : { fehler: `Bitte wähle einen Wert von 1 bis ${bis}.` };
    }
    case "kurztext":
    case "langtext": {
      if (typeof v !== "string") return { fehler: "Diese Antwort können wir nicht lesen. Gib sie bitte noch einmal ein." };
      const max = f.art === "kurztext" ? MAX_TEXT_KURZ : MAX_TEXT_LANG;
      if (v.length > max) return { fehler: `Deine Antwort darf höchstens ${max} Zeichen lang sein.` };
      return { wert: v.trim() };
    }
    case "zahl": {
      if (typeof v !== "number" || !Number.isFinite(v)) return { fehler: "Bitte gib eine Zahl ein." };
      if (f.min !== undefined && v < f.min) return { fehler: `Die Zahl muss mindestens ${f.min} sein.` };
      if (f.max !== undefined && v > f.max) return { fehler: `Die Zahl darf höchstens ${f.max} sein.` };
      return { wert: v };
    }
    case "datum":
      return typeof v === "string" && istDatum(v)
        ? { wert: v }
        : { fehler: "Bitte wähle ein gültiges Datum." };
    case "abschnitt":
      return { fehler: "Ein Abschnitt hat keine Antwort." };
  }
}

/**
 * Prüft die rohen Antworten gegen die Fragen. Unbekannte Schlüssel und
 * Antworten auf `abschnitt` werden verworfen; leere, nicht verpflichtende
 * Fragen fehlen im Ergebnis. Rein und ohne Server-Importe — läuft auch im Browser.
 */
export function pruefeAntworten(fragen: Frage[], roh: unknown): Pruefung {
  if (typeof roh !== "object" || roh === null || Array.isArray(roh)) {
    return { ok: false, fehler: { _: "Deine Antworten sind nicht angekommen. Bitte lade die Seite neu." } };
  }
  const quelle = roh as Record<string, unknown>;
  const antworten: Record<string, Antwortwert> = Object.create(null);
  const fehler: Record<string, string> = Object.create(null);
  for (const f of fragen) {
    if (f.art === "abschnitt") continue;
    const v = Object.hasOwn(quelle, f.id) ? quelle[f.id] : undefined;
    if (leer(v)) {
      if (f.pflicht) fehler[f.id] = PFLICHT;
      continue;
    }
    const r = pruefeEine(f, v);
    if ("fehler" in r) fehler[f.id] = r.fehler;
    else antworten[f.id] = r.wert;
  }
  return Object.keys(fehler).length > 0 ? { ok: false, fehler } : { ok: true, antworten };
}
