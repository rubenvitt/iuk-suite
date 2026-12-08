import { mischeStabil } from "../mischen";
import type { Antwortwert } from "./antworten";
import type { Frage, FrageArt } from "./fragen";

export type Auswertung = { frageId: string; art: FrageArt; anzahl: number } & (
  | { verteilung: { label: string; anzahl: number }[]; mittel?: number; sonstigesTexte?: string[] }
  | { texte: string[] }
  | { min: number; median: number; max: number }
);

function zaehle(labels: string[], werte: string[]): { label: string; anzahl: number }[] {
  const m = new Map(labels.map((l) => [l, 0]));
  for (const w of werte) m.set(w, (m.get(w) ?? 0) + 1);
  return [...m].map(([label, anzahl]) => ({ label, anzahl }));
}

/** Wertet je Frage (ohne `abschnitt`) alle Antworten aus; Freitexte kommen stabil durchmischt. */
export function werteAus(
  fragen: Frage[],
  antworten: Record<string, Antwortwert>[],
): Auswertung[] {
  const out: Auswertung[] = [];
  for (const f of fragen) {
    if (f.art === "abschnitt") continue;
    const werte = antworten
      .map((a) => (Object.hasOwn(a, f.id) ? a[f.id] : undefined))
      .filter((v): v is Exclude<Antwortwert, null> => v !== undefined && v !== null);
    const basis = { frageId: f.id, art: f.art, anzahl: werte.length };
    const optionen = f.optionen ?? [];
    /** Zählt nach Options-ID; die Beschriftung kommt erst danach dazu. */
    const nachId = (ids: string[], mitSonstiges: boolean, sonstigesAnzahl: number) => {
      const n = new Map<string, number>();
      for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
      const zeilen = optionen.map((o) => ({ label: o.text, anzahl: n.get(o.id) ?? 0 }));
      if (mitSonstiges) zeilen.push({ label: "Sonstiges", anzahl: sonstigesAnzahl });
      return zeilen;
    };

    switch (f.art) {
      case "einfach":
      case "liste": {
        const ids: string[] = [];
        const frei: string[] = [];
        for (const v of werte) {
          if (typeof v === "string") ids.push(v);
          else if (typeof v === "object" && !Array.isArray(v)) {
            if (v.sonstiges) frei.push(v.sonstiges);
          }
        }
        const verteilung = nachId(ids, !!f.sonstiges, frei.length);
        out.push(
          f.sonstiges
            ? { ...basis, verteilung, sonstigesTexte: mischeStabil(frei, (t) => t) }
            : { ...basis, verteilung },
        );
        break;
      }
      case "mehrfach": {
        const ids = werte.flatMap((v) => (Array.isArray(v) ? v : []));
        out.push({ ...basis, verteilung: nachId(ids, false, 0) });
        break;
      }
      case "janein":
        out.push({ ...basis, verteilung: zaehle(["Ja", "Nein"], werte.map((v) => (v === true ? "Ja" : "Nein"))) });
        break;
      case "skala": {
        const bis = f.skala?.bis ?? 5;
        const zahlen = werte.filter((v): v is number => typeof v === "number");
        const labels = Array.from({ length: bis }, (_, i) => String(i + 1));
        const verteilung = zaehle(labels, zahlen.map(String));
        out.push(
          zahlen.length > 0
            ? { ...basis, verteilung, mittel: zahlen.reduce((s, n) => s + n, 0) / zahlen.length }
            : { ...basis, verteilung },
        );
        break;
      }
      case "zahl": {
        const z = werte.filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
        if (z.length === 0) {
          out.push({ ...basis, verteilung: [] });
          break;
        }
        const mitte = Math.floor(z.length / 2);
        const median = z.length % 2 ? z[mitte] : (z[mitte - 1] + z[mitte]) / 2;
        out.push({ ...basis, min: z[0], median, max: z[z.length - 1] });
        break;
      }
      case "datum": {
        const d = werte.filter((v): v is string => typeof v === "string").sort();
        out.push({ ...basis, verteilung: zaehle([], d) });
        break;
      }
      case "kurztext":
      case "langtext": {
        const t = werte.filter((v): v is string => typeof v === "string");
        out.push({ ...basis, texte: mischeStabil(t, (s) => s) });
        break;
      }
    }
  }
  return out;
}
