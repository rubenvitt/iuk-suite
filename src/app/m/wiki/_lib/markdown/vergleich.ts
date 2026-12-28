/**
 * Zeilenweiser Vergleich zweier Fassungen für den Verlauf (längste gemeinsame Teilfolge). Gleiche Zeilen am Anfang
 * und Ende werden vorab abgeschnitten; ist der Rest zu groß für die Tabelle (`ZELLEN_MAX`), gilt er als ganz
 * ersetzt — der Verlauf bleibt bedienbar statt den Server zu blockieren.
 */
export type VergleichsArt = "gleich" | "weg" | "neu";
export interface VergleichsZeile { art: VergleichsArt; zeile: string; altNr: number | null; neuNr: number | null }

const ZELLEN_MAX = 4_000_000;

export function zeilenVergleich(alt: string, neu: string): VergleichsZeile[] {
  const a = alt.replace(/\r\n?/g, "\n").split("\n");
  const b = neu.replace(/\r\n?/g, "\n").split("\n");
  let vorn = 0;
  while (vorn < a.length && vorn < b.length && a[vorn] === b[vorn]) vorn++;
  let hinten = 0;
  while (hinten < a.length - vorn && hinten < b.length - vorn && a[a.length - 1 - hinten] === b[b.length - 1 - hinten]) hinten++;

  const raus: VergleichsZeile[] = [];
  for (let i = 0; i < vorn; i++) raus.push({ art: "gleich", zeile: a[i], altNr: i + 1, neuNr: i + 1 });

  const am = a.slice(vorn, a.length - hinten);
  const bm = b.slice(vorn, b.length - hinten);
  const n = am.length;
  const m = bm.length;
  if (n * m > ZELLEN_MAX) {
    am.forEach((z, i) => raus.push({ art: "weg", zeile: z, altNr: vorn + i + 1, neuNr: null }));
    bm.forEach((z, j) => raus.push({ art: "neu", zeile: z, altNr: null, neuNr: vorn + j + 1 }));
  } else {
    const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = am[i] === bm[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j]) { raus.push({ art: "gleich", zeile: am[i], altNr: vorn + i + 1, neuNr: vorn + j + 1 }); i++; j++; }
      else if (t[i + 1][j] >= t[i][j + 1]) { raus.push({ art: "weg", zeile: am[i], altNr: vorn + i + 1, neuNr: null }); i++; }
      else { raus.push({ art: "neu", zeile: bm[j], altNr: null, neuNr: vorn + j + 1 }); j++; }
    }
    for (; i < n; i++) raus.push({ art: "weg", zeile: am[i], altNr: vorn + i + 1, neuNr: null });
    for (; j < m; j++) raus.push({ art: "neu", zeile: bm[j], altNr: null, neuNr: vorn + j + 1 });
  }

  for (let k = hinten; k > 0; k--) raus.push({ art: "gleich", zeile: a[a.length - k], altNr: a.length - k + 1, neuNr: b.length - k + 1 });
  return raus;
}

/** Wie viele Zeilen dazu- und weggekommen sind. */
export function vergleichsSumme(v: readonly VergleichsZeile[]): { neu: number; weg: number } {
  return { neu: v.filter((z) => z.art === "neu").length, weg: v.filter((z) => z.art === "weg").length };
}
