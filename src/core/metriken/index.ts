/**
 * FACHLICHE KENNZAHLEN für Grafana (IDA-483) — der Vertrag zwischen den Modulen, die Zahlen herausgeben
 * (`<modul>/_lib/metriken.ts`), und dem Portal, das sie einsammelt und im Prometheus-Textformat ausliefert
 * (`portal/_lib/metriken`). Dasselbe Muster wie `core/faelligkeiten`: das Portal liest keine fremde Datenbank.
 *
 * NUR ZÄHLWERTE. Kein Label trägt eine Person, eine Kennung aus `quelle_id`, einen Freitext oder eine
 * Bemerkung — Labels sind Namen von Einheiten, Orten, Artikeln, Arten und feste Wörter. Die Zahlen gehen
 * in Rubens Grafana auf r-server (Entscheidung 08.12.2026, `iuk-server/docs/iuk-suite.md`).
 *
 * ZÄHLER SIND AUS DER DATENBANK ABGELEITET, nicht im Prozess hochgezählt: ein Neustart setzt nichts zurück,
 * und die zwei Container eines Rollouts (`--scale suite=2`) geben dieselbe Zahl aus.
 *
 * Kein `"use client"` (Falle 6), keine Abhängigkeit außer dem Typ.
 */

export type Labels = Readonly<Record<string, string>>;

export interface Messreihe {
  /** Prometheus-Name, `snake_case`; Zähler enden auf `_total`. */
  name: string;
  /** Eine Zeile für `# HELP`. */
  hilfe: string;
  typ: "gauge" | "counter";
  werte: { labels: Labels; wert: number }[];
}

const NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function maskiere(wert: string): string {
  return wert.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

function zahl(wert: number): string {
  if (Number.isNaN(wert)) return "NaN";
  if (wert === Infinity) return "+Inf";
  if (wert === -Infinity) return "-Inf";
  return String(wert);
}

/**
 * Das Prometheus-Textformat (Version 0.0.4). Gleichnamige Reihen werden zusammengelegt; eine Reihe, die
 * dieselben Labels zweimal trägt, summiert sie, statt Prometheus eine doppelte Zeile zu liefern (die
 * den ganzen Abruf verwürfe).
 */
export function alsPrometheusText(reihen: readonly Messreihe[]): string {
  const nachName = new Map<string, Messreihe>();
  for (const r of reihen) {
    if (!NAME.test(r.name)) throw new Error(`Ungültiger Kennzahlname: ${r.name}`);
    const da = nachName.get(r.name);
    if (da && da.typ !== r.typ) throw new Error(`Kennzahl ${r.name} als ${da.typ} und ${r.typ}`);
    if (da) da.werte.push(...r.werte);
    else nachName.set(r.name, { ...r, werte: [...r.werte] });
  }
  const zeilen: string[] = [];
  for (const r of nachName.values()) {
    zeilen.push(`# HELP ${r.name} ${r.hilfe.replace(/\\/g, "\\\\").replace(/\n/g, " ")}`);
    zeilen.push(`# TYPE ${r.name} ${r.typ}`);
    const summen = new Map<string, number>();
    for (const w of r.werte) {
      const paare = Object.entries(w.labels)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => {
          if (!LABEL.test(k) || k.startsWith("__")) throw new Error(`Ungültiges Label ${k} an ${r.name}`);
          return `${k}="${maskiere(v)}"`;
        });
      const schluessel = paare.length > 0 ? `{${paare.join(",")}}` : "";
      summen.set(schluessel, (summen.get(schluessel) ?? 0) + w.wert);
    }
    for (const [schluessel, wert] of summen) zeilen.push(`${r.name}${schluessel} ${zahl(wert)}`);
  }
  return zeilen.length > 0 ? `${zeilen.join("\n")}\n` : "";
}

/** Zählt Zeilen nach einem Schlüssel aus Labels — für die vielen `count(*) group by`, ohne SQL je Kennzahl. */
export function zaehle<T>(zeilen: readonly T[], labels: (z: T) => Labels, wert: (z: T) => number = () => 1): Messreihe["werte"] {
  const summen = new Map<string, { labels: Labels; wert: number }>();
  for (const z of zeilen) {
    const l = labels(z);
    const k = JSON.stringify(Object.entries(l).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    const da = summen.get(k);
    if (da) da.wert += wert(z);
    else summen.set(k, { labels: l, wert: wert(z) });
  }
  return [...summen.values()];
}
