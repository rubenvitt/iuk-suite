/**
 * IDA-490, Etappe 2 — DER WEG IN DEN TECHNISCHEN CHECK DER FAHRZEUGVERWALTUNG. Nach dem Fahrzeug-QR bietet
 * die Auswahlseite (`helfer/fahrzeug/page.tsx`) neben dem Lagerbuch-Check „Fahrzeug technisch prüfen“ an; der
 * Knopf geht auf `helfer/fahrzeug/technik/route.ts`, die hier prüft und weiterleitet.
 *
 * Angeboten wird er nur, wenn die Einheit ein Fahrzeug ist, mit einem Stammfahrzeug verknüpft (`stammId`), und
 * die Fahrzeugverwaltung eine Adresse hat (`moduleUrl`). Erlaubt nur mit Reichweite „check“ und einer Karte, die
 * an keine oder an GENAU diese Einheit gebunden ist, oder mit einer Anmeldung.
 *
 * Aus dem Modul fahrzeuge kommt nur, was `fahrzeuge/_lib/bereitstellung.ts` herausgibt. Kein `"use client"`.
 */
import { eq } from "drizzle-orm";
import { moduleUrl } from "@/core/shell/moduleUrl";
import type { DB } from "../_db/client";
import { lagerorte } from "../_db/schema";
import { darf } from "./helferBereich";
import type { HelferZugang } from "./helferZugang";

export type TechnikEinheit = { id: string; einheitenart: string | null; stammId: string | null };

/** Die Verknüpfung einer Einheit; `null`, wenn es sie nicht gibt. */
export function technikEinheit(db: DB, lagerortId: string): TechnikEinheit | null {
  const e = db.select({ id: lagerorte.id, einheitenart: lagerorte.einheitenart, stammId: lagerorte.stammId, typ: lagerorte.typ, aktiv: lagerorte.aktiv })
    .from(lagerorte).where(eq(lagerorte.id, lagerortId)).get();
  return e && e.typ === "fahrzeug" && e.aktiv ? { id: e.id, einheitenart: e.einheitenart, stammId: e.stammId } : null;
}

/** Hat diese Einheit einen technischen Check? Fahrzeug, verknüpft, Fahrzeugverwaltung erreichbar. */
export function hatTechnikCheck(e: TechnikEinheit | null, url: (key: string) => string | null = moduleUrl): e is TechnikEinheit & { stammId: string } {
  return e !== null && e.einheitenart === "fahrzeug" && !!e.stammId && url("fahrzeuge") !== null;
}

/** Darf dieser Zugang an dieser Einheit technisch prüfen? */
export function darfTechnikCheck(z: HelferZugang, einheitId: string): boolean {
  if (z.herkunft === "konto") return true;
  return darf(z.reichweite, "check") && (!z.fahrzeugBindung || z.fahrzeugBindung === einheitId);
}

/** Darf dieser Zugang einen Mangel an diesem Fahrzeug melden? Wie beim Mangelweg des Lagerbuchs jede Karte, außer sie hängt an einer anderen Einheit. */
export const darfFahrzeugMelden = (z: HelferZugang, einheitId: string): boolean =>
  z.herkunft === "konto" || !z.fahrzeugBindung || z.fahrzeugBindung === einheitId;

/** Die Herkunft, die der Check in der Fahrzeugverwaltung vermerkt: die Beschriftung der Karte, sonst „Lagerbuch“. */
export const technikQuelle = (z: HelferZugang): string => (z.herkunft === "token" ? `Lagerbuch: ${z.label}` : "Lagerbuch");

/** Der Pfad in die Fahrzeugverwaltung: zum technischen Check oder zu „Mangel melden“ am Fahrzeug. */
export const technikPfad = (einheitId: string, ziel: "check" | "melden" = "check"): string =>
  `/helfer/fahrzeug/technik?${new URLSearchParams({ fz: einheitId, ...(ziel === "melden" ? { ziel } : {}) })}`;
