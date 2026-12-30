/**
 * DIE KURZADRESSE EINES GERÄTS (IDA-520): `/ap01` statt des QR-Codes, vor allem für Rechner, an denen niemand
 * scannt. Aus dem Namen gebildet, wie es `0010_wartungsplan.sql` für den Bestand getan hat. Rein (Falle 6).
 */
export const KURZ_ADRESSE_MAX = 24;
export const KURZ_MUSTER = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Erste Pfadteile des Moduls und der Suite; ein Gerät darf keinen davon belegen. */
export const KURZ_BELEGT: ReadonlySet<string> = new Set([
  "g", "m", "api", "login", "geraete", "plaene", "arten", "pruefarten", "pruefungen", "maengel", "gruppen", "etiketten",
]);

/** „Drohne Süd 1“ wird „drohnesued1“; leer, wenn der Name keinen Buchstaben und keine Ziffer hat. */
export function kurzAus(name: string): string {
  return name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "").slice(0, KURZ_ADRESSE_MAX);
}

/** Die erste freie Adresse zu diesem Namen: `ap01`, sonst `ap01-2`, `ap01-3` … */
export function freieAdresse(name: string, belegt: (kurz: string) => boolean): string | null {
  const k = kurzAus(name);
  if (!k) return null;
  if (!KURZ_BELEGT.has(k) && !belegt(k)) return k;
  for (let n = 2; ; n++) {
    const mit = `${k.slice(0, KURZ_ADRESSE_MAX - 1 - String(n).length)}-${n}`;
    if (!belegt(mit)) return mit;
  }
}
