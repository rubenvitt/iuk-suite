/**
 * IDA-484 — DER EIGENE FACHPLAN EINER EINHEIT, und die Vorschläge, aus denen er entsteht.
 *
 * Ruben 27.12.2026: „Der Lageplan soll auch individuell erstellt werden können. Erstelle 1–2
 * Vorschläge, aber mach das dann frei konfigurierbar. Auch die Reihenfolge.“ Die Vorschläge sind
 * nur der Anfang: angelegt wird ein gewöhnlicher Fachplan, den der Editor danach frei ändert
 * (Fächer, Seite, Lage, Reihenfolge im Check).
 *
 * Kein "use client", kein Icon-Import (Fallen 6 und 7): Lesepfad, Action und Tests rechnen hier.
 *
 * ⚠️ DER SERVER RECHNET DEN VORSCHLAG BEIM ANLEGEN NEU. Der Client schickt nur, WELCHEN er will;
 * was in der Vorschau stand, ist eine Anzeige, keine Eingabe.
 */
import type { Kasten, Umriss } from "./grundriss";
import { fachSchluessel, laufwegFolge, seiteTragbar, type Lagen, type Seite } from "./laufweg";

/** `kasten`: der gezogene Platz auf der Lagekarte; fehlt er, gilt die Vorgabe aus der Seite. */
export type FachEntwurf = { name: string; seite: Seite; reihenfolge: number; schritt: number; kasten?: Kasten | null;
  /** IDA-540: eine Tasche trägt ihren Umriss, ihre Fächer nennen sie (`taschen.ts`). */
  umriss?: Umriss | null; tasche?: string | null;
};

export const VORSCHLAG_ARTEN = ["kopie", "faecher", "leer"] as const;
export type VorschlagArt = (typeof VORSCHLAG_ARTEN)[number];

/** `umriss` nur bei der Kopie: die Zeichnung des Vorbilds kommt mit. */
export type EigenerPlanVorschlag = { art: VorschlagArt; titel: string; faecher: FachEntwurf[]; umriss?: Umriss };

/**
 * Die Seite, die ein Fachname nahelegt — „Heck – Geräte“ liegt am Heck, „Notfallrucksack“ ist
 * tragbar. Alles andere kommt nach innen; die Verwaltung verschiebt es danach.
 */
export function seiteAusName(name: string): Seite {
  const n = name.toLocaleLowerCase("de");
  if (/\blinks\b/.test(n)) return "links";
  if (/\brechts\b/.test(n)) return "rechts";
  if (/\bheck/.test(n)) return "heck";
  if (seiteTragbar(n)) return "tragbar";
  return "innen";
}

/** Ein bestehender Plan als Entwurf: Lage und Reihenfolge im Check bleiben, wie sie sind. */
export function planKopie(faecher: readonly FachEntwurf[]): FachEntwurf[] {
  const lagen: Lagen = new Map(faecher.map((f) => [fachSchluessel(f.name), f]));
  return [...faecher]
    .sort((a, b) => laufwegFolge(lagen)(a.name, b.name))
    .map((f, i) => ({ name: f.name, seite: f.seite, reihenfolge: f.reihenfolge, schritt: i + 1, kasten: f.kasten ?? null,
      ...(f.tasche ? { tasche: f.tasche, umriss: f.umriss ?? null } : {}),
    }));
}

/**
 * Die Fächer, die an der Einheit wirklich vorkommen, als Plan. Was der bisherige Plan schon verortet,
 * behält seine Lage; der Rest bekommt die Seite aus dem Namen und den nächsten Platz dort. Die
 * Reihenfolge im Check ist die bisherige Laufweg-Folge, Unverortetes in natürlicher Folge dahinter.
 */
export function planAusFaechern(labels: Iterable<string>, lagen: Lagen): FachEntwurf[] {
  const eindeutig = new Map<string, string>();
  for (const l of labels) {
    const s = fachSchluessel(l);
    if (s !== "" && !eindeutig.has(s)) eindeutig.set(s, l.trim());
  }
  const namen = [...eindeutig.values()].sort(laufwegFolge(lagen));
  const belegt = new Map<Seite, number>();
  for (const name of namen) {
    const lage = lagen.get(fachSchluessel(name));
    if (lage) belegt.set(lage.seite, Math.max(belegt.get(lage.seite) ?? 0, lage.reihenfolge));
  }
  return namen.map((name, i) => {
    const lage = lagen.get(fachSchluessel(name));
    if (lage) return { name, seite: lage.seite, reihenfolge: lage.reihenfolge, schritt: i + 1 };
    const seite = seiteAusName(name);
    const reihenfolge = (belegt.get(seite) ?? 0) + 1;
    belegt.set(seite, reihenfolge);
    return { name, seite, reihenfolge, schritt: i + 1 };
  });
}

/** Zwei Entwürfe mit denselben Fächern an denselben Stellen sind ein Vorschlag, nicht zwei. */
function gleich(a: readonly FachEntwurf[], b: readonly FachEntwurf[]): boolean {
  const k = (f: FachEntwurf) => `${fachSchluessel(f.name)}|${f.seite}|${f.reihenfolge}|${f.schritt}`;
  return a.length === b.length && a.map(k).join("\n") === b.map(k).join("\n");
}

/**
 * Die Vorschläge für den eigenen Plan, höchstens zwei, dazu immer „leer“ als letzter Weg.
 * `vorlage` ist der gemeinsame Plan, von dem kopiert würde (der zugewiesene, sonst der nach Typ).
 */
export function eigenerPlanVorschlaege({
  vorlage,
  labels,
  lagen,
}: {
  vorlage: { name: string; faecher: readonly FachEntwurf[]; umriss?: Umriss } | null;
  labels: readonly string[];
  lagen: Lagen;
}): EigenerPlanVorschlag[] {
  const aus: EigenerPlanVorschlag[] = [];
  if (vorlage && vorlage.faecher.length > 0) {
    aus.push({
      art: "kopie", titel: `Wie „${vorlage.name}“`, faecher: planKopie(vorlage.faecher),
      ...(vorlage.umriss ? { umriss: vorlage.umriss } : {}),
    });
  }
  const eigene = planAusFaechern(labels, lagen);
  if (eigene.length > 0 && !(aus[0] && gleich(aus[0].faecher, eigene))) {
    aus.push({ art: "faecher", titel: "Aus den Fächern dieser Einheit", faecher: eigene });
  }
  aus.push({ art: "leer", titel: "Leer beginnen", faecher: [] });
  return aus;
}

/** Der Name des eigenen Plans: der Name der Einheit, bei Gleichstand mit einem Zusatz. */
export function eigenerPlanName(einheitName: string, vergeben: ReadonlySet<string>): string {
  const basis = einheitName.trim() || "Einheit";
  const frei = (n: string) => !vergeben.has(fachSchluessel(n));
  if (frei(basis)) return basis;
  const mitZusatz = `${basis} (eigener Plan)`;
  if (frei(mitZusatz)) return mitZusatz;
  for (let i = 2; ; i++) {
    const n = `${mitZusatz} ${i}`;
    if (frei(n)) return n;
  }
}
