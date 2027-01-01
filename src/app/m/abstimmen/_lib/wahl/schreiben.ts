/**
 * Schreibende Bausteine der Wahl, geteilt von den Server Actions (`_actions/wahl.ts`) und dem lokalen Seed.
 * Zugangs- und Zustandsprüfungen machen die Aufrufer; hier stehen nur Eingabeform und Schreibweise.
 */
import { customAlphabet } from "nanoid";
import { eq, max } from "drizzle-orm";
import { z } from "zod";
import { randomId } from "@/core/zufallsId";
import type { AbstimmenDb } from "../../_db/client";
import { wahlCodes, wahlen, wahlKandidaten } from "../../_db/schema";
import { serverSchluessel } from "../geheimnis";
import { BEAMER_GEHEIMNIS_ZEICHEN } from "./abfragen";
import { wahlArt } from "./art";
import { hashWahlcode, neuerWahlcode, verschliesseCode } from "./codes";
import { passtInUrne } from "./urne/krypto";
import { WAHL_REIHENFOLGE } from "./zustand";

export const MAX_KANDIDIERENDE = 20;

const PLAETZE_FEHLER = "Trag bei den Plätzen eine Zahl von 1 bis 100 ein.";

export const wahlEingabe = z.object({
  titel: z.string().trim().min(1, "Gib einen Titel an.").max(200, "Der Titel darf höchstens 200 Zeichen lang sein."),
  beschreibung: z.string().trim().max(2000, "Die Beschreibung darf höchstens 2000 Zeichen lang sein.").optional(),
  plaetze: z.number(PLAETZE_FEHLER).int(PLAETZE_FEHLER).min(1, PLAETZE_FEHLER).max(100, PLAETZE_FEHLER),
  reihenfolge: z.enum(WAHL_REIHENFOLGE),
  kandidaten: z
    .array(z.object({ name: z.string().trim().min(1, "Jede Person braucht einen Namen.").max(120, "Ein Name darf höchstens 120 Zeichen lang sein."), zusatz: z.string().trim().max(200, "Ein Zusatz darf höchstens 200 Zeichen lang sein.").nullish() }))
    .max(MAX_KANDIDIERENDE, `Auf den Stimmzettel passen höchstens ${MAX_KANDIDIERENDE} Kandidierende.`),
  frist: z.number().int().positive().nullish(),
});
export type WahlEingabe = z.infer<typeof wahlEingabe>;
/** Was die Oberfläche schickt (vor `trim` und Prüfung). */
export type WahlEingabeRoh = z.input<typeof wahlEingabe>;

/** Die Transaktion von `db.transaction`. */
export type Tx = Parameters<Parameters<AbstimmenDb["transaction"]>[0]>[0];

export const ZU_GROSS = "Der Stimmzettel wird zu lang. Kürz Namen und Zusätze oder nimm weniger Personen auf.";

const beamerGeheimnis = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", BEAMER_GEHEIMNIS_ZEICHEN);

/**
 * Kandidaten-IDs sind kurz (16 Zeichen, ~95 Bit): sie stehen im Stimmzettel, und der ist auf 1024 Byte begrenzt.
 * Mit UUIDs (36 Zeichen) passten im Modus „einzeln“ nur 19 Personen hinein, mit diesen alle 20 mit Luft. Nur die
 * Schreibweise neuer Kandidaten ändert sich — Auszählung und Prüfung lesen die ID als beliebige Zeichenkette, schon
 * gespeicherte Wahlen mit UUIDs zählen wie bisher.
 */
const kandidatId = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", 16);

/** Kandidierende mit frischen IDs; `null`, wenn der größte Stimmzettel nicht in die Urne passt. */
export function neueKandidaten(e: WahlEingabe): { id: string; name: string; zusatz: string | null; position: number }[] | null {
  const liste = e.kandidaten.map((k, position) => ({ id: kandidatId(), name: k.name, zusatz: k.zusatz || null, position }));
  const ids = liste.map((k) => k.id);
  return passtInUrne({ art: wahlArt(ids.length, e.plaetze), kandidatenIds: ids, plaetze: e.plaetze }) ? liste : null;
}

/** Legt eine Wahl im Entwurf an (eine Transaktion). Wirft `ZU_GROSS`, wenn der Zettel nicht passt. */
export function legeWahlAn(db: AbstimmenDb, besitzerSub: string, e: WahlEingabe, jetzt = Date.now()): string {
  const kandidaten = neueKandidaten(e);
  if (!kandidaten) throw new Error(ZU_GROSS);
  const id = randomId();
  db.transaction((tx) => {
    tx.insert(wahlen).values({
      id,
      besitzerSub,
      titel: e.titel,
      beschreibung: e.beschreibung ?? "",
      plaetze: e.plaetze,
      reihenfolge: e.reihenfolge,
      status: "entwurf",
      frist: e.frist ?? null,
      beamerGeheimnis: beamerGeheimnis(),
      erstellt: jetzt,
    }).run();
    if (kandidaten.length) tx.insert(wahlKandidaten).values(kandidaten.map((k) => ({ ...k, wahlId: id }))).run();
  });
  return id;
}

/**
 * Neue Codes (Hash + serverseitig verschlüsselter Klartext), laufend nummeriert. Das Ableiten der Schlüssel ist
 * asynchron; zurück kommt der synchrone Schreibschritt für die Transaktion des Aufrufers.
 */
export async function neueCodes(wahlId: string, anzahl: number): Promise<(tx: Tx) => void> {
  const [hashSchluessel, lesbarSchluessel] = await Promise.all([serverSchluessel("code-hash"), serverSchluessel("code-lesbar")]);
  const codes = new Set<string>();
  while (codes.size < anzahl) codes.add(neuerWahlcode());
  const zeilen = [...codes].map((code) => ({ hash: hashWahlcode(code, hashSchluessel), lesbar: verschliesseCode(code, lesbarSchluessel) }));
  return (tx) => {
    const bisher = tx.select({ n: max(wahlCodes.nummer) }).from(wahlCodes).where(eq(wahlCodes.wahlId, wahlId)).get()?.n ?? 0;
    for (let i = 0; i < zeilen.length; i += 100) {
      tx.insert(wahlCodes).values(zeilen.slice(i, i + 100).map((z, j) => ({ wahlId, nummer: bisher + i + j + 1, ...z }))).run();
    }
  };
}
