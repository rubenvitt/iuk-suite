/**
 * IDA-441 — DER LAUFWEG UM DIE EINHEIT, nur aus Seite und Reihenfolge eines Fachs.
 *
 * Kein "use client", kein Icon-Import (Fallen 6 und 7): Server, Check-Insel und Druckblatt lesen
 * dieselben Funktionen. Eine zweite Sortierung im Client liefe beim nächsten Griff auseinander, und
 * dann ginge das Papier in einer anderen Richtung um das Fahrzeug als der Schirm.
 *
 * DER RUNDGANG IST FEST (Ruben, 06.12.2026): Fahrerseite von vorn nach hinten, Heck von links nach
 * rechts, Beifahrerseite von hinten nach vorn, dann der Innenraum und zuletzt, was man heraustragen
 * kann (Notfallrucksack, Koffer). Start ist immer vorn links. Die Reihenfolge eines Fachs zählt je
 * Seite ab 1 — links und rechts VON VORN, am Heck von links —, damit „rechts, 2. Fach" am Fahrzeug
 * dasselbe heißt wie in der Liste. Rechts läuft der Weg deshalb rückwärts durch die Zahlen.
 *
 * ⚠️ EIN FACH OHNE LAGE (das Label steht in keinem Fachplan, oder die Einheit hat keinen) KOMMT
 * HINTER ALLE FÄCHER MIT LAGE, in der alten natürlichen Folge („Fach 2" vor „Fach 10"). So ändert
 * sich für eine Einheit ohne Fachplan nichts, und eine halb gepflegte Einheit verliert kein Fach.
 */
export const SEITEN = ["links", "heck", "rechts", "innen", "tragbar"] as const;
export type Seite = (typeof SEITEN)[number];

/** Die Wörter am Bildschirm — `wortliste.md`: Seite heißt, wie man sie vor dem Fahrzeug nennt. */
export const SEITE_LABEL: Record<Seite, string> = {
  links: "Links",
  heck: "Heck",
  rechts: "Rechts",
  innen: "Innen",
  tragbar: "Tragbar",
};

/** Was ein Fach an Lage trägt. */
export type FachLage = { seite: Seite; reihenfolge: number };

export function istSeite(wert: unknown): wert is Seite {
  return typeof wert === "string" && (SEITEN as readonly string[]).includes(wert);
}

/**
 * Die Form, in der ein Fach-Label und ein Fach im Plan als dasselbe gelten — dieselbe wie
 * `lower(trim(name))` am Eindeutigkeitsindex `idx_faecher_name_je_plan`, also nur U+0020 und nur
 * ASCII (Begründung und Messung bei `normalisiereSchrankName`, `_lib/schrankName.ts`). Nicht von
 * dort importiert: jene Datei zieht das Schema nach, und diese hier liest auch die Check-Insel.
 */
export function fachSchluessel(label: string): string {
  return label.replace(/^ +| +$/g, "").replace(/[A-Z]/g, (zeichen) => zeichen.toLowerCase());
}

/** „links, 3. Fach" · „tragbar, 1. Fach" — die Lage in einer Zeile. */
export function lageText(lage: FachLage): string {
  return `${SEITE_LABEL[lage.seite].toLocaleLowerCase("de")}, ${lage.reihenfolge}. Fach`;
}

/** Wo auf dem Rundgang ein Fach steht: kleiner heißt früher. */
function wegRang(lage: FachLage): [number, number] {
  const seite = SEITEN.indexOf(lage.seite);
  return [seite, lage.seite === "rechts" ? -lage.reihenfolge : lage.reihenfolge];
}

/** Die natürliche Folge zweier Labels ohne Lage — „Fach 2" vor „Fach 10" (IDA-434). */
export function fachFolge(a: string, b: string): number {
  return a.localeCompare(b, "de", { numeric: true });
}

/** Die Lage eines Labels in einer Lage-Tabelle (Schlüssel aus `fachSchluessel`), sonst `null`. */
export type Lagen = ReadonlyMap<string, FachLage>;
export function lageVon(lagen: Lagen, label: string | null): FachLage | null {
  return label === null ? null : lagen.get(fachSchluessel(label)) ?? null;
}

/**
 * Zwei Fach-Labels in Laufweg-Folge. Mit Lage vor ohne Lage; mit Lage nach dem Rundgang, bei
 * Gleichstand nach dem Namen; ohne Lage in der natürlichen Folge. `null` (gar kein Fach) zuletzt.
 */
export function laufwegFolge(lagen: Lagen) {
  return (a: string | null, b: string | null): number => {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    const la = lageVon(lagen, a);
    const lb = lageVon(lagen, b);
    if (la && lb) {
      const [sa, ra] = wegRang(la);
      const [sb, rb] = wegRang(lb);
      return sa - sb || ra - rb || fachFolge(a, b);
    }
    if (la || lb) return la ? -1 : 1;
    return fachFolge(a, b);
  };
}

/**
 * Wie `laufwegFolge`, aber OHNE FACHPLAN NEUTRAL (immer 0). Für Listen, die bisher nicht nach Fach
 * sortiert waren (Geräte, Flaschen, Plomben, BZ-Geräte): ohne Plan bleibt ihre alte Ordnung.
 */
export function laufwegFolgeMitPlan(lagen: Lagen) {
  return lagen.size === 0 ? () => 0 : laufwegFolge(lagen);
}

/** Die verschiedenen Labels in Laufweg-Folge, ohne Dubletten (erste Schreibweise gewinnt). */
export function faecherImLaufweg(labels: Iterable<string>, lagen: Lagen): string[] {
  const gesehen = new Map<string, string>();
  for (const label of labels) {
    if (!gesehen.has(label)) gesehen.set(label, label);
  }
  return [...gesehen.values()].sort(laufwegFolge(lagen));
}

/** Ein Ding mit Fach in Laufweg-Folge; bei gleichem Fach nach `name`. */
export function nachLaufweg<T extends { fachLabel: string | null; name: string }>(
  dinge: readonly T[],
  lagen: Lagen,
): T[] {
  const folge = laufwegFolge(lagen);
  return [...dinge].sort((a, b) => folge(a.fachLabel, b.fachLabel) || a.name.localeCompare(b.name, "de"));
}

/**
 * DIE LAGEKARTE als Daten: je Seite die Fächer in Reihenfolge. Gezeichnet wird daraus ein Grundriss
 * (`_ui/Lagekarte.tsx`) — links und rechts entlang des Fahrzeugs von vorn, das Heck darunter, innen
 * und tragbar daneben.
 */
export type KartenFach = { name: string; reihenfolge: number };
export function lagekarte(faecher: readonly (FachLage & { name: string })[]): Record<Seite, KartenFach[]> {
  const karte = Object.fromEntries(SEITEN.map((s) => [s, [] as KartenFach[]])) as Record<Seite, KartenFach[]>;
  for (const f of faecher) karte[f.seite].push({ name: f.name, reihenfolge: f.reihenfolge });
  for (const s of SEITEN) {
    karte[s].sort((a, b) => a.reihenfolge - b.reihenfolge || fachFolge(a.name, b.name));
  }
  return karte;
}

/**
 * Die Lagen als Liste — für eine Client-Insel, die keine `Map` als Prop bekommen soll (eine Map
 * überquert die RSC-Grenze nicht).
 */
export type LageEintrag = { schluessel: string; seite: Seite; reihenfolge: number };
export function lagenAlsListe(lagen: Lagen): LageEintrag[] {
  return [...lagen].map(([schluessel, l]) => ({ schluessel, seite: l.seite, reihenfolge: l.reihenfolge }));
}
export function lagenAusListe(liste: readonly LageEintrag[]): Map<string, FachLage> {
  return new Map(liste.map((l) => [l.schluessel, { seite: l.seite, reihenfolge: l.reihenfolge }]));
}
