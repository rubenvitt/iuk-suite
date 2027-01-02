/**
 * IDA-540 — TASCHEN IM FACHPLAN (Ruben 01.01.2027, Entwurf A): Rucksack, Tasche und Koffer stehen im
 * Check als eigener Abschnitt mit eigenem Umriss, getrennt von den Fächern des Fahrzeugs.
 *
 * EINE TASCHE IST EIN FACH MIT EIGENEM UMRISS (`faecher.umriss`); ihre Fächer zeigen auf sie
 * (`faecher.tasche_id`). So bleibt `fach_label` überall der Schlüssel: gespeichert heißt ein Fach
 * darin „Notfallrucksack – Deckelfach“, gezeigt wird „Deckelfach“. Was am Namen der Tasche selbst
 * hängt, gehört zur ganzen Tasche (ihre Plombe) oder ist noch keinem Fach zugeteilt („Ohne Fach“).
 *
 * Kein "use client" (vgl. `grundriss.ts`).
 */
import { type Kasten, type TaschenUmriss, type Umriss, FLAECHE, TASCHEN_UMRISSE } from "./grundriss";
import { fachSchluessel, seiteTragbar } from "./laufweg";

/** `tasche`: der Name der Tasche, zu der das Fach gehört; bei der Tasche selbst ihr eigener. */
export type ImPlan = { name: string; tasche?: string | null; umriss?: Umriss | null };

const TRENNER = " – ";
export const OHNE_FACH = "Ohne Fach";

/** Liegt das Fach direkt am Fahrzeug? Die Tasche selbst tut es, ihre Fächer nicht. */
export const amFahrzeug = (f: ImPlan): boolean => !f.tasche || !!f.umriss;

/** Der gespeicherte Name eines Fachs in einer Tasche. Wer ihn schon ganz eintippt, bekommt ihn nicht doppelt. */
export function nameInTasche(tasche: string, fach: string): string {
  return `${tasche}${TRENNER}${kurzName(fach, tasche) ?? fach}`;
}

/** „Deckelfach“ statt „Notfallrucksack – Deckelfach“; `null` bei der Tasche selbst. */
export function kurzName(name: string, tasche: string | null | undefined): string | null {
  if (!tasche) return name;
  if (fachSchluessel(name) === fachSchluessel(tasche)) return null;
  const kopf = `${tasche}${TRENNER}`;
  return fachSchluessel(name).startsWith(fachSchluessel(kopf.trimStart())) ? name.slice(kopf.length) : name;
}

/** Ein Fach außerhalb seines Abschnitts, etwa in der Holliste: „Notfallrucksack, Deckelfach“. */
export function voller(name: string, tasche: string | null | undefined): string {
  const kurz = kurzName(name, tasche);
  return tasche && kurz !== null && kurz !== name ? `${tasche}, ${kurz}` : name;
}

/** „Rucksack – Deckel“ und „Rucksack - Front“ haben denselben Kopf „Rucksack“. */
export function namensKopf(name: string): string | null {
  const m = /^(.+?)\s+[–—-]\s+\S/.exec(name.trim());
  return m ? m[1]! : null;
}

/** Der Name ohne seine Tasche davor: „Deckel“ aus „Rucksack – Deckel“, „Rucksack - Deckel“ und „Rucksack Deckel“. */
export function ohneKopf(name: string, kopf: string): string {
  const n = name.trim();
  if (!fachSchluessel(n).startsWith(fachSchluessel(kopf))) return n;
  return /^(?:\s+[–—-])?\s+(\S.*)$/.exec(n.slice(kopf.trim().length))?.[1] ?? n;
}

/** Wie die Tasche aus diesen Fächern heißen könnte: ihr gemeinsamer Anfang, wenn er nach einer Tasche klingt. */
export function taschenName(namen: readonly string[]): string | null {
  const worte = namen.map((n) => n.trim().split(/\s+/));
  const erste = worte[0] ?? [];
  let i = 0;
  while (i < erste.length && worte.every((w) => w[i] !== undefined && fachSchluessel(w[i]!) === fachSchluessel(erste[i]!))) i++;
  const kopf = namen.length === 1 ? namensKopf(namen[0]!) : erste.slice(0, i).join(" ").replace(/[\s–—-]+$/, "");
  return kopf && seiteTragbar(kopf) ? kopf : null;
}

export type Ort<T> = { tasche: string | null; faecher: T[] };

/** Fasst Fächer je Ort zusammen, in der Folge, in der die Orte zuerst vorkommen. */
export function jeOrt<T>(faecher: readonly T[], tascheVon: (f: T) => string | null | undefined): Ort<T>[] {
  const orte = new Map<string | null, Ort<T>>();
  for (const f of faecher) {
    const tasche = tascheVon(f) ?? null;
    const ort = orte.get(tasche) ?? { tasche, faecher: [] };
    ort.faecher.push(f);
    orte.set(tasche, ort);
  }
  return [...orte.values()];
}

/**
 * Die Fächer eines Plans, Ort für Ort: erst alles am Fahrzeug, dann Tasche für Tasche. Eine Tasche
 * steht nur dann vor dem Fahrzeug, wenn sie vor seinem ersten Fach kommt. In einer Tasche kommt
 * „Ohne Fach“ zuletzt. `sortiert` ist die gespeicherte Folge des Laufwegs.
 */
export function nachOrten<T extends ImPlan>(sortiert: readonly T[]): T[] {
  if (!sortiert.some((f) => f.umriss)) return [...sortiert];
  const fahrzeug = sortiert.filter((f) => !f.tasche);
  const beginn = fahrzeug.length > 0 ? sortiert.indexOf(fahrzeug[0]!) : -1;
  const taschen = sortiert.filter((f) => f.umriss);
  const ganz = (t: T) => [...sortiert.filter((f) => f.tasche === t.name && !f.umriss), t];
  return [
    ...taschen.filter((t) => sortiert.indexOf(t) < beginn).flatMap(ganz),
    ...fahrzeug,
    ...taschen.filter((t) => sortiert.indexOf(t) >= beginn).flatMap(ganz),
  ];
}

/** Die Fächer, mit denen eine neue Tasche beginnt; gezogen, umbenannt und gelöscht wird danach. */
export const TASCHEN_FAECHER: Record<TaschenUmriss, { name: string; kasten: Kasten }[]> = {
  rucksack: [
    { name: "Deckelfach", kasten: { x: 8, y: 2, breite: 14, hoehe: 2 } },
    { name: "Hauptfach", kasten: { x: 8, y: 4, breite: 14, hoehe: 4 } },
    { name: "Vorderfach", kasten: { x: 8, y: 8, breite: 14, hoehe: 3 } },
    { name: "Seitentasche links", kasten: { x: 3, y: 6, breite: 4, hoehe: 5 } },
    { name: "Seitentasche rechts", kasten: { x: 23, y: 6, breite: 4, hoehe: 5 } },
  ],
  "rucksack-offen": [
    { name: "Links oben", kasten: { x: 1, y: 4, breite: 4, hoehe: 3 } },
    { name: "Links unten", kasten: { x: 1, y: 8, breite: 4, hoehe: 3 } },
    { name: "Deckel oben", kasten: { x: 6, y: 2, breite: 9, hoehe: 5 } },
    { name: "Deckel unten", kasten: { x: 6, y: 7, breite: 9, hoehe: 5 } },
    { name: "Hauptfach oben", kasten: { x: 15, y: 2, breite: 9, hoehe: 5 } },
    { name: "Hauptfach unten", kasten: { x: 15, y: 7, breite: 9, hoehe: 5 } },
    { name: "Rechts", kasten: { x: 25, y: 4, breite: 4, hoehe: 7 } },
  ],
  tasche: [
    { name: "Hauptfach", kasten: { x: 4, y: 5, breite: 15, hoehe: 6 } },
    { name: "Außentasche", kasten: { x: 20, y: 5, breite: 8, hoehe: 6 } },
  ],
  tragetasche: [
    { name: "Deckel", kasten: { x: 5, y: 3, breite: 20, hoehe: 3 } },
    { name: "Links", kasten: { x: 5, y: 6, breite: 7, hoehe: 6 } },
    { name: "Mitte", kasten: { x: 12, y: 6, breite: 6, hoehe: 6 } },
    { name: "Rechts", kasten: { x: 18, y: 6, breite: 7, hoehe: 6 } },
  ],
  koffer: [
    { name: "Deckel", kasten: { x: 4, y: 2, breite: 22, hoehe: 2 } },
    { name: "Hauptfach", kasten: { x: 4, y: 5, breite: 13, hoehe: 6 } },
    { name: "Einsatz", kasten: { x: 18, y: 5, breite: 8, hoehe: 6 } },
  ],
};

/** Passende Zeichnung zum Namen: „Notfallrucksack“ ist ein Rucksack, „Sauerstoffkoffer“ ein Koffer. */
export function umrissAusName(name: string): TaschenUmriss {
  const n = name.toLocaleLowerCase("de");
  return /koffer|kiste|box/.test(n) ? "koffer" : /rucksack/.test(n) ? "rucksack" : /tragetasche/.test(n) ? "tragetasche" : "tasche";
}

/** „innen hinten“, „links vorn“: wo die Tasche im Fahrzeug steht; daneben gezeichnet hat sie keinen Ort. */
export function standort(kasten: Kasten | null, umriss: Umriss): string | null {
  const f = umriss === "ohne" ? null : FLAECHE[umriss];
  if (!kasten || !f || (TASCHEN_UMRISSE as readonly Umriss[]).includes(umriss)) return null;
  const x = ((kasten.x + kasten.breite / 2) * 10 - f.x) / f.breite;
  const y = ((kasten.y + kasten.hoehe / 2) * 10 - f.y) / f.hoehe;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  const seite = y < 0.28 ? "links" : y > 0.72 ? "rechts" : "innen";
  return x > 0.66 ? `${seite} vorn` : x < 0.34 ? `${seite} hinten` : seite === "innen" ? "innen" : `${seite} in der Mitte`;
}

/** Ein freier Name in der Tasche: „Fach 1“, „Fach 2“ … */
export function naechsterName(tasche: string, da: readonly string[]): string {
  const belegt = new Set(da.map(fachSchluessel));
  let i = 1;
  while (belegt.has(fachSchluessel(nameInTasche(tasche, `Fach ${i}`)))) i++;
  return nameInTasche(tasche, `Fach ${i}`);
}

