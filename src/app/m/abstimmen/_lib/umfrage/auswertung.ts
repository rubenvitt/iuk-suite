import { mischeStabil } from "../mischen";
import type { Antwortwert } from "./antworten";
import type { Frage, FrageArt } from "./fragen";

export type Auswertung = { frageId: string; art: FrageArt; anzahl: number } & (
  | { verteilung: { label: string; anzahl: number }[]; mittel?: number }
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
      .map((a) => a[f.id])
      .filter((v): v is Exclude<Antwortwert, null> => v !== undefined && v !== null);
    const basis = { frageId: f.id, art: f.art, anzahl: werte.length };
    const textVon = new Map((f.optionen ?? []).map((o) => [o.id, o.text]));
    const optLabels = (f.optionen ?? []).map((o) => o.text);

    switch (f.art) {
      case "einfach":
      case "liste": {
        const labels = werte.map((v) =>
          typeof v === "object" && !Array.isArray(v) ? "Sonstiges" : (textVon.get(String(v)) ?? String(v)),
        );
        out.push({ ...basis, verteilung: zaehle(f.sonstiges ? [...optLabels, "Sonstiges"] : optLabels, labels) });
        break;
      }
      case "mehrfach": {
        const labels = werte.flatMap((v) => (Array.isArray(v) ? v.map((id) => textVon.get(id) ?? id) : []));
        out.push({ ...basis, verteilung: zaehle(optLabels, labels) });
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
