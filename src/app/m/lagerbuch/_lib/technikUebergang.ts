/**
 * IDA-490, Etappe 2 — DER WEG IN DEN TECHNISCHEN CHECK DER FAHRZEUGVERWALTUNG. Nach dem Fahrzeug-QR bietet
 * die Auswahlseite (`helfer/fahrzeug/page.tsx`) neben dem Lagerbuch-Check „Fahrzeug technisch prüfen“ an; der
 * Knopf geht auf `helfer/fahrzeug/technik/route.ts`, die hier prüft und weiterleitet.
 *
 * Angeboten wird er nur, wenn die Einheit zu einem Stammfahrzeug gehört und die Fahrzeugverwaltung eine Adresse hat
 * (`moduleUrl`). Sie gehört dazu über den Abgleich (`stammId`), sonst über Kennzeichen oder Funkkenner: die Karten, die
 * schon in den Fahrzeugen kleben, hängen auch an Taschen und an nie abgeglichenen Einheiten (IDA-493). Erlaubt nur mit Reichweite „check“ und einer Karte, die
 * an keine oder an GENAU diese Einheit gebunden ist, oder mit einer Anmeldung.
 *
 * Aus dem Modul fahrzeuge kommt nur, was `fahrzeuge/_lib/bereitstellung.ts` herausgibt. Kein `"use client"`.
 */
import { and, count, eq, isNull } from "drizzle-orm";
import { bereitgestellteFahrzeuge, einsatzbereitschaft, kurzname, type BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { moduleUrl } from "@/core/shell/moduleUrl";
import type { DB } from "../_db/client";
import { lagerorte, maengel } from "../_db/schema";
import { darf } from "./helferBereich";
import type { HelferZugang } from "./helferZugang";

export type TechnikEinheit = { id: string; stammId: string | null };

const eng = (s: string | null): string => (s ?? "").toUpperCase().replace(/[^A-ZÄÖÜ0-9]/g, "");

/**
 * Das eine Fahrzeug im Dienst, das dasselbe Kennzeichen trägt, sonst das eine, dessen Funkkenner oder Kurzname der Name
 * der Einheit ist. Trifft es mehrere, ist es keins. Ein Kennzeichen ohne Ziffer („UE-RK ?“) ist ein Platzhalter.
 */
export function stammZurEinheit(e: { name: string; kennung: string | null }, stamm: readonly BereitgestelltesFahrzeug[]): string | null {
  const imDienst = stamm.filter((f) => f.aktiv);
  const schild = eng(e.kennung);
  const einer = (treffer: BereitgestelltesFahrzeug[]) => (treffer.length === 1 ? treffer[0].id : null);
  if (/\d/.test(schild)) {
    const treffer = imDienst.filter((f) => eng(f.kennzeichen) === schild);
    if (treffer.length > 0) return einer(treffer);
  }
  const name = eng(e.name);
  return name === "" ? null : einer(imDienst.filter((f) => f.funkkenner && (eng(f.funkkenner) === name || eng(kurzname(f)) === name)));
}

/** Die Einheit mit ihrem Stammfahrzeug; `null`, wenn es sie nicht gibt. */
export function technikEinheit(db: DB, lagerortId: string): TechnikEinheit | null {
  const e = db.select({ id: lagerorte.id, name: lagerorte.name, kennung: lagerorte.kennung, einheitenart: lagerorte.einheitenart, stammId: lagerorte.stammId, typ: lagerorte.typ, aktiv: lagerorte.aktiv })
    .from(lagerorte).where(eq(lagerorte.id, lagerortId)).get();
  if (!e || e.typ !== "fahrzeug" || !e.aktiv) return null;
  // Der Verweis gilt nur am Fahrzeug; an einer Tasche ist er ein Rest.
  if (e.einheitenart === "fahrzeug" && e.stammId) return { id: e.id, stammId: e.stammId };
  try {
    return { id: e.id, stammId: stammZurEinheit(e, bereitgestellteFahrzeuge().fahrzeuge) };
  } catch {
    // Fahrzeugverwaltung nicht lesbar: der Lagerbuch-Check läuft weiter.
    return { id: e.id, stammId: null };
  }
}

/** Hat diese Einheit einen technischen Check? Fahrzeug bekannt, Fahrzeugverwaltung erreichbar. */
export function hatTechnikCheck(e: TechnikEinheit | null, url: (key: string) => string | null = moduleUrl): e is TechnikEinheit & { stammId: string } {
  return e !== null && !!e.stammId && url("fahrzeuge") !== null;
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

/** Was die Auswahl an der Einheit (`_ui/CheckArtWahl.tsx`) neben Kurz- und Voll-Check zeigt. */
export type PruefWahl = {
  technik: boolean;
  /** Aus der Fahrzeugverwaltung; `null` ohne technischen Check oder wenn sie nicht lesbar ist. */
  einsatz: ReturnType<typeof einsatzbereitschaft>;
  /** Offene Mängel an Ausrüstung und Fahrzeug zusammen. */
  offen: number;
};

export function pruefWahl(db: DB, zugang: HelferZugang, einheitId: string): PruefWahl {
  const einheit = technikEinheit(db, einheitId);
  const ausruestung = db.select({ n: count() }).from(maengel)
    .where(and(eq(maengel.lagerortId, einheitId), isNull(maengel.erledigtAt))).get()?.n ?? 0;
  if (!hatTechnikCheck(einheit) || !darfTechnikCheck(zugang, einheitId)) return { technik: false, einsatz: null, offen: ausruestung };
  let einsatz: PruefWahl["einsatz"] = null;
  try {
    einsatz = einsatzbereitschaft(einheit.stammId);
  } catch {
    // Fahrzeugverwaltung nicht lesbar: kein Chip, die Auswahl bleibt.
  }
  return { technik: true, einsatz, offen: ausruestung + (einsatz?.offen ?? 0) };
}
