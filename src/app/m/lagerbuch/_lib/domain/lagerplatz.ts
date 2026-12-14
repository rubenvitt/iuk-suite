/**
 * IDA-476 — DER FESTE PLATZ EINES ARTIKELS IM LAGER: Stammplatz und Nachfüllplatz.
 *
 * Kein "use client", kein Icon-Import (Fallen 6 und 7): Server, Check-Insel und Verwaltung lesen
 * dieselben Wörter.
 *
 * Ein Platz ist Schrank + Ebene + Fach, jedes Teil optional. Der STAMMPLATZ ist, wo der Artikel
 * hingehört; der NACHFÜLLPLATZ, wo der Vorrat liegt (Entscheidungen Ruben 14.12.2026). Gebucht wird
 * weiter je Schrank — eine Charge darf woanders liegen, der Platz gehört dem Artikel, nicht ihr.
 *
 * Wörter am Bildschirm (`helfer-sprache`): Teile mit Komma, keine Punkt-Ketten, keine Pfeile —
 * „Schrank 1, Ebene 2, Fach A-01“.
 */
export type Platz = { schrank: string | null; ebene: number | null; fach: string | null };

/** Ebenen zählen ab 1 (unten oder oben, wie das Lager es hält). */
export const EBENE_MAX = 20;

/** Hat der Platz überhaupt eine Angabe? */
export function hatPlatz(p: Platz | null): p is Platz {
  return p !== null && (p.schrank !== null || p.ebene !== null || (p.fach ?? "").trim() !== "");
}

/**
 * Der Platz als Text. Ohne Schrank und Ebene bleibt es beim alten Wort „{Lager}-Fach A-01“, damit
 * ein Lager ohne gepflegte Plätze genau so aussieht wie vorher; ohne Schrank, aber mit Ebene steht
 * der Lagername vorn.
 */
export function platzText(lagerName: string, p: Platz): string {
  const fach = (p.fach ?? "").trim();
  if (p.schrank === null && p.ebene === null) return fach ? `${lagerName}-Fach ${fach}` : lagerName;
  return [
    p.schrank ?? lagerName,
    p.ebene !== null ? `Ebene ${p.ebene}` : null,
    fach ? `Fach ${fach}` : null,
  ].filter((teil): teil is string => teil !== null).join(", ");
}

/**
 * Wie die Holliste die Plätze ordnet: nach Schrank (in seiner Lagerfolge), dann Ebene, dann Fach.
 * `schrankRang` ist die Stelle des Schranks im Lager; ohne Schrank (Wurzel) vorn.
 */
export type PlatzRang = [number, number, string];
export function platzRang(p: Platz, schrankRang: number | null): PlatzRang {
  // Ein Artikel ganz ohne Platz kommt ans Ende, wie früher das leere Fach.
  if (!hatPlatz(p)) return [Number.MAX_SAFE_INTEGER, 0, ""];
  return [schrankRang ?? -1, p.ebene ?? 0, (p.fach ?? "").trim()];
}
export function vergleichePlatzRang(a: PlatzRang, b: PlatzRang): number {
  return a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2], "de", { numeric: true });
}

/** Was der Check über die Plätze eines Artikels weiß. `stammBestand` `null` = unbekannt (kein Schrank). */
export type HolPlaetze = {
  stammplatz: string; stammRang: PlatzRang;
  nachfuellplatz: string | null; nachfuellRang: PlatzRang | null;
  stammBestand: number | null;
};

/**
 * WOHER DIE HELFERIN HOLT, wenn `nehmen` Stück fehlen (Entscheidung „Zweiter Platz, Check nennt ihn“):
 * zuerst der Stammplatz; reicht er sicher nicht, der Rest vom Nachfüllplatz. Ist der Stammplatz leer,
 * gleich der Nachfüllplatz. Weiß der Check den Bestand am Stammplatz nicht, nennt er den
 * Nachfüllplatz für den Fall, dass es nicht reicht.
 */
export type HolWeg = {
  erst: string; erstRang: PlatzRang;
  rest: { platz: string; art: "rest" | "falls" } | null;
};
export function holWeg(p: HolPlaetze, nehmen: number): HolWeg {
  const stamm = { erst: p.stammplatz, erstRang: p.stammRang };
  if (p.nachfuellplatz === null || p.nachfuellRang === null) return { ...stamm, rest: null };
  if (p.stammBestand === null) return { ...stamm, rest: { platz: p.nachfuellplatz, art: "falls" } };
  if (p.stammBestand <= 0) return { erst: p.nachfuellplatz, erstRang: p.nachfuellRang, rest: null };
  if (p.stammBestand < nehmen) return { ...stamm, rest: { platz: p.nachfuellplatz, art: "rest" } };
  return { ...stamm, rest: null };
}
