/**
 * Eingabeprüfung für Einsatzbereitschaft und Meldungen (IDA-490). Ohne Direktive, damit Dialoge und Server
 * Actions dasselbe Schema lesen. Hier steht, was sich an der Eingabe allein prüfen lässt; was den Bestand
 * braucht (Pflichttext je Status, Bestätigung einer Freigabe, Datum nicht nach heute), prüft `regeln.ts`.
 */
import { z } from "zod";
import { istTag } from "../akte/eingabe";
import { CHECK_ARTEN, EINSATZ_STATUS, MELDUNG_STATUS, type CheckFilter, type EinsatzEingabe, type MeldungEingabe, type MeldungFilter } from "./typen";

const text = (max: number) => z.string({ error: "Bitte als Text angeben." }).trim().max(max, `Höchstens ${max} Zeichen.`);

export const einsatzEingabe = z.object({
  status: z.enum(EINSATZ_STATUS, { error: "Wähl einen Status." }),
  text: text(300).default(""),
  name: text(120).min(1, "Name fehlt."),
  bestaetigt: z.boolean().default(false),
});

export const meldungEingabe = z.object({
  status: z.enum(MELDUNG_STATUS, { error: "Wähl einen Status." }),
  zustaendig: text(120).default(""),
  notizen: text(4000).default(""),
  massnahme: text(1000).default(""),
  erledigtAm: z.union([z.null(), z.string().trim()]).default(null)
    .transform((s) => (s === "" ? null : s))
    .refine((s) => s === null || istTag(s), "Gib das Datum als Tag an, zum Beispiel 03.11.2026."),
});

type Gleich<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _vertrag: [Gleich<z.output<typeof einsatzEingabe>, EinsatzEingabe>, Gleich<z.output<typeof meldungEingabe>, MeldungEingabe>] = [true, true];
void _vertrag;

/* ---------- Filter aus der Adresse (`?fahrzeug=…&status=…&zeitraum=30`) ---------- */

/** Die Zeiträume des Filters in Tagen vor heute; `alle` = ohne Grenze. */
export const ZEITRAEUME = [
  { wert: "7", text: "Letzte 7 Tage" },
  { wert: "30", text: "Letzte 30 Tage" },
  { wert: "90", text: "Letzte 90 Tage" },
  { wert: "365", text: "Letzte 12 Monate" },
] as const;
export type ZeitraumWert = (typeof ZEITRAEUME)[number]["wert"];

type Roh = Record<string, string | string[] | undefined>;
const eins = (r: Roh, k: string): string | null => {
  const v = r[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length <= 64 ? s : null;
};

/** Kalendertag `tage` Tage vor `tag`, reine Kalenderrechnung. */
export function tageVor(tag: string, tage: number): string {
  const [j, m, t] = tag.split("-").map(Number);
  return new Date(Date.UTC(j, m - 1, t - tage)).toISOString().slice(0, 10);
}

function zeitraumAus(r: Roh, heute: string): { zeitraum: ZeitraumWert | null; von: string | null } {
  const z = eins(r, "zeitraum");
  const treffer = ZEITRAEUME.find((x) => x.wert === z);
  return treffer ? { zeitraum: treffer.wert, von: tageVor(heute, Number(treffer.wert) - 1) } : { zeitraum: null, von: null };
}

export interface ListenFilter<F> {
  filter: F;
  /** Was die Filterleiste zeigt. */
  werte: { fahrzeug: string | null; zeitraum: ZeitraumWert | null; status?: string | null; art?: string | null };
}

export function meldungFilterAus(r: Roh, heute: string): ListenFilter<MeldungFilter> {
  const fahrzeug = eins(r, "fahrzeug");
  const s = eins(r, "status");
  const status = (MELDUNG_STATUS as readonly string[]).includes(s ?? "") ? (s as MeldungFilter["status"]) : null;
  const { zeitraum, von } = zeitraumAus(r, heute);
  return { filter: { fahrzeug, status, von }, werte: { fahrzeug, status: status ?? null, zeitraum } };
}

export function checkFilterAus(r: Roh, heute: string): ListenFilter<CheckFilter> {
  const fahrzeug = eins(r, "fahrzeug");
  const a = eins(r, "art");
  const art = (CHECK_ARTEN as readonly string[]).includes(a ?? "") ? (a as CheckFilter["art"]) : null;
  const { zeitraum, von } = zeitraumAus(r, heute);
  return { filter: { fahrzeug, art, von }, werte: { fahrzeug, art: art ?? null, zeitraum } };
}
