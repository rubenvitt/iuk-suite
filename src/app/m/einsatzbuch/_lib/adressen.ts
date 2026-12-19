/**
 * Straßen und Orte je Postleitzahl für die Vorschläge im Formular (IDA-480). Quelle ist die
 * OpenPLZ API (https://www.openplzapi.org, Straßenverzeichnis je PLZ). Die Suite fragt sie und
 * hält das Ergebnis je PLZ `FRISCH_TAGE` Tage in `plz_verzeichnis`; Straßen ändern sich selten.
 * Antwortet die Quelle nicht, gilt der alte Stand, auch wenn er älter ist. Gibt es keinen, bekommt
 * der Rechner nichts, und das Formular bleibt ohne Vorschläge.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { plzVerzeichnis } from "../_db/schema";
import { adressenAntwort, type AdressenAntwort } from "./anbindung/vertrag";
import type { Db } from "./stammdaten/daten";
import { kuerze } from "./umsysteme";

export const PLZ_MUSTER = /^\d{5}$/;
export const FRISCH_TAGE = 30;

const QUELLE = "https://openplzapi.org/de";
/** Größte Seite, die die OpenPLZ API ausliefert. */
const SEITE = 50;
/** 5000 Straßen (Grenze im Vertrag); die größten Postleitzahlen haben gut 1000. */
const SEITEN_HOECHSTENS = 100;
/** So viele Seiten gleichzeitig, um die freie Quelle nicht zu fluten. */
const GLEICHZEITIG = 4;
const ZEITLIMIT_MS = 10_000;
const TEXT_HOECHSTENS = 200;

export type Abruf = (url: string, init: RequestInit) => Promise<Response>;
const standardAbruf: Abruf = (url, init) => fetch(url, init);

const strassenSeite = z.array(z.object({ name: z.string(), locality: z.string() }));
const orteSeite = z.array(z.object({ name: z.string() }));

/** Die Quelle kürzt „Straße“ zu „Str.“; im Formular steht es ausgeschrieben (`Bahnhofstraße 12`). */
export function schreibeAus(name: string): string {
  return name.replace(/([Ss])tr\.(?=$|[\s-])/g, (_, s: string) => `${s}traße`);
}

const sortiere = (a: string, b: string) => a.localeCompare(b, "de");

/** Eine Seite der Quelle samt Gesamtzahl der Seiten (`x-total-pages`); `null`, wenn sie nicht antwortet. */
async function seite<T>(abruf: Abruf, url: string, schema: z.ZodType<T>): Promise<{ daten: T; seiten: number } | null> {
  let antwort: Response;
  try {
    antwort = await abruf(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(ZEITLIMIT_MS),
    });
  } catch {
    return null;
  }
  if (!antwort.ok) return null;
  let roh: unknown;
  try {
    roh = await antwort.json();
  } catch {
    return null;
  }
  const geprueft = schema.safeParse(roh);
  if (!geprueft.success) return null;
  const seiten = Number(antwort.headers.get("x-total-pages") ?? "1");
  return { daten: geprueft.data, seiten: Number.isInteger(seiten) && seiten > 0 ? seiten : 1 };
}

/** Fragt die Quelle nach allen Orten und Straßen einer Postleitzahl; `null`, wenn eine Seite fehlt. */
export async function holeVonOpenPlz(plz: string, abruf: Abruf = standardAbruf): Promise<AdressenAntwort | null> {
  const strassenUrl = (nr: number) => `${QUELLE}/Streets?postalCode=${plz}&page=${nr}&pageSize=${SEITE}`;
  const [orte, erste] = await Promise.all([
    seite(abruf, `${QUELLE}/Localities?postalCode=${plz}&page=1&pageSize=${SEITE}`, orteSeite),
    seite(abruf, strassenUrl(1), strassenSeite),
  ]);
  if (!orte || !erste) return null;
  const strassen = [...erste.daten];
  const rest = Array.from({ length: Math.min(erste.seiten, SEITEN_HOECHSTENS) - 1 }, (_, i) => i + 2);
  for (let i = 0; i < rest.length; i += GLEICHZEITIG) {
    const teil = await Promise.all(rest.slice(i, i + GLEICHZEITIG).map((nr) => seite(abruf, strassenUrl(nr), strassenSeite)));
    for (const s of teil) {
      if (!s) return null;
      strassen.push(...s.daten);
    }
  }

  const ortNamen = new Set<string>();
  for (const o of orte.daten) if (o.name.trim()) ortNamen.add(kuerze(o.name.trim(), TEXT_HOECHSTENS));
  const gesehen = new Set<string>();
  const liste: AdressenAntwort["strassen"] = [];
  for (const s of strassen) {
    const name = kuerze(schreibeAus(s.name.trim()), TEXT_HOECHSTENS);
    const ort = kuerze(s.locality.trim(), TEXT_HOECHSTENS);
    if (!name || !ort) continue;
    ortNamen.add(ort);
    const schluessel = `${name}\u0000${ort}`;
    if (gesehen.has(schluessel)) continue;
    gesehen.add(schluessel);
    liste.push({ name, ort });
  }
  liste.sort((a, b) => sortiere(a.name, b.name) || sortiere(a.ort, b.ort));
  return { plz, orte: [...ortNamen].sort(sortiere).slice(0, 200), strassen: liste.slice(0, 5000) };
}

/** Laufende Abrufe je PLZ: Fragen zwei Rechner zugleich, geht nur eine Anfragefolge hinaus. */
const laufend = new Map<string, Promise<AdressenAntwort | null>>();

function gespeichert(db: Db, plz: string): { inhalt: AdressenAntwort; abgerufenAm: Date } | null {
  const zeile = db.select().from(plzVerzeichnis).where(eq(plzVerzeichnis.plz, plz)).get();
  if (!zeile) return null;
  let roh: unknown;
  try {
    roh = JSON.parse(zeile.inhalt);
  } catch {
    return null;
  }
  const geprueft = adressenAntwort.safeParse(roh);
  return geprueft.success ? { inhalt: geprueft.data, abgerufenAm: zeile.abgerufenAm } : null;
}

/**
 * Orte und Straßen einer Postleitzahl, aus dem Zwischenspeicher, solange er jünger als
 * `FRISCH_TAGE` ist, sonst frisch von der Quelle. Antwortet die Quelle nicht, gilt der alte Stand;
 * `null` nur, wenn es keinen gibt.
 */
export async function adressenZurPlz(db: Db, plz: string, jetzt: Date = new Date(), abruf: Abruf = standardAbruf): Promise<AdressenAntwort | null> {
  if (!PLZ_MUSTER.test(plz)) throw new Error("keine Postleitzahl");
  const alt = gespeichert(db, plz);
  if (alt && jetzt.getTime() - alt.abgerufenAm.getTime() < FRISCH_TAGE * 86_400_000) return alt.inhalt;
  let abfrage = laufend.get(plz);
  if (!abfrage) {
    abfrage = holeVonOpenPlz(plz, abruf).finally(() => laufend.delete(plz));
    laufend.set(plz, abfrage);
  }
  const neu = await abfrage;
  if (!neu) return alt?.inhalt ?? null;
  db.insert(plzVerzeichnis).values({ plz, inhalt: JSON.stringify(neu), abgerufenAm: jetzt })
    .onConflictDoUpdate({ target: plzVerzeichnis.plz, set: { inhalt: JSON.stringify(neu), abgerufenAm: jetzt } })
    .run();
  return neu;
}
