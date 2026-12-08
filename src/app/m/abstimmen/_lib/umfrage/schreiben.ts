/**
 * Schreibende Bausteine der Umfrage, geteilt von den Server Actions (`_actions/umfrage.ts`) und dem lokalen
 * Seed. Zugangs- und Zustandsprüfungen machen die Aufrufer; hier stehen nur Eingabeform und Schreibweise.
 */
import { customAlphabet } from "nanoid";
import { z } from "zod";
import { zeitFormat } from "@/core/zeit";
import { randomId } from "@/core/zufallsId";
import type { AbstimmenDb } from "../../_db/client";
import { umfragen } from "../../_db/schema";
import { UMFRAGE_GEHEIMNIS_ZEICHEN } from "./abfragen";
import type { Antwortwert } from "./antworten";
import { fragenSchema, type Frage } from "./fragen";

export const MAX_TITEL = 200;
export const MAX_RAHMENTEXT = 5000;

export const umfrageTitel = z.string().trim().min(1, "Bitte einen Titel angeben.").max(MAX_TITEL, `Höchstens ${MAX_TITEL} Zeichen im Titel.`);

export const umfrageEingabe = z.object({
  titel: umfrageTitel,
  einleitung: z.string().trim().max(MAX_RAHMENTEXT, `Höchstens ${MAX_RAHMENTEXT} Zeichen.`),
  abschluss: z.string().trim().max(MAX_RAHMENTEXT, `Höchstens ${MAX_RAHMENTEXT} Zeichen.`),
  fragen: fragenSchema,
  frist: z.number().int().positive().nullish(),
});
export type UmfrageEingabe = z.infer<typeof umfrageEingabe>;

const geheimnis = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", UMFRAGE_GEHEIMNIS_ZEICHEN);

/** Neues Geheimnis für den öffentlichen Link (24 Zeichen aus 62, ≈ 143 Bit). */
export function neuesUmfrageGeheimnis(): string {
  return geheimnis();
}

/** Kalendertag `JJJJ-MM-TT` in der Suite-Zone — je Aufruf gerechnet, nie auf Modulebene eingefroren. */
export function tagVon(ms: number): string {
  return zeitFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

/** Die Frage, mit der jede neue Umfrage beginnt: eine leere Einfachauswahl mit einer leeren Option. */
export function leereFrage(): Frage {
  return { id: randomId(), art: "einfach", titel: "", pflicht: false, optionen: [{ id: randomId(), text: "" }] };
}

/** Legt eine Umfrage an (Status nach Wahl, Vorgabe Entwurf). */
export function legeUmfrageAn(
  db: AbstimmenDb,
  besitzerSub: string,
  e: { titel: string; einleitung?: string; abschluss?: string; fragen: Frage[]; frist?: number | null },
  jetzt = Date.now(),
): string {
  const id = randomId();
  db.insert(umfragen).values({
    id,
    besitzerSub,
    titel: e.titel,
    einleitung: e.einleitung ?? "",
    abschluss: e.abschluss ?? "",
    fragen: JSON.stringify(e.fragen),
    geheimnis: neuesUmfrageGeheimnis(),
    status: "entwurf",
    frist: e.frist ?? null,
    erstellt: jetzt,
  }).run();
  return id;
}

/** Eine geprüfte Antwort (Ergebnis von `pruefeAntworten`) mit Kalendertag; keine Uhrzeit, keine IP. */
export function antwortZeile(umfrageId: string, antworten: Record<string, Antwortwert>, jetzt = Date.now()) {
  return { id: randomId(), umfrageId, antworten: JSON.stringify(antworten), tag: tagVon(jetzt) };
}
