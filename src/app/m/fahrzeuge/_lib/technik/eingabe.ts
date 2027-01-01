/**
 * Eingabeprüfung für Einsatzbereitschaft und Meldungen (IDA-490). Ohne Direktive, damit Dialoge und Server
 * Actions dasselbe Schema lesen. Hier steht, was sich an der Eingabe allein prüfen lässt; was den Bestand
 * braucht (Pflichttext je Status, Bestätigung einer Freigabe, Datum nicht nach heute), prüft `regeln.ts`.
 */
import { z } from "zod";
import { SEITE_VERALTET } from "@/core/formular/fehler";
import { istTag } from "../akte/eingabe";
import { BEGRUENDUNG_MAX, BEMERKUNG_MAX, BESCHREIBUNG_MAX, MAX_FOTOS_JE_MANGEL, MAX_MAENGEL, NAME_MAX, STELLE_MAX } from "./grenzen";
import {
  CHECK_ARTEN, EINSATZ_STATUS, EINSCHAETZUNGEN, ERGEBNISSE, FUELLSTUFEN, MELDUNG_STATUS,
  type CheckEingabe, type CheckFilter, type DirektEingabe, type EinsatzEingabe, type MeldungEingabe, type MeldungFilter, type SperrEingabe,
} from "./typen";

const text = (was: string, max: number) => z.string({ error: `${was} fehlt.` }).trim().max(max, `Kürz den Text bei „${was}“ auf höchstens ${max} Zeichen.`);

export const einsatzEingabe = z.object({
  status: z.enum(EINSATZ_STATUS, { error: "Wähl einen Status." }),
  text: text("Begründung", 300).default(""),
  name: text("Name", 120).min(1, "Name fehlt."),
  bestaetigt: z.boolean().default(false),
});

export const meldungEingabe = z.object({
  status: z.enum(MELDUNG_STATUS, { error: "Wähl einen Status." }),
  zustaendig: text("Zuständig", 120).default(""),
  notizen: text("Notizen", 4000).default(""),
  massnahme: text("Maßnahme", 1000).default(""),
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

/* ---------- Erfassung des technischen Checks (Etappe 2) ---------- */

const kennung = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, SEITE_VERALTET);
const anzahlFotos = z.number().int().min(0).max(MAX_FOTOS_JE_MANGEL, `Je Mangel gehen höchstens ${MAX_FOTOS_JE_MANGEL} Fotos mit.`);

const neuerMangel = z.object({
  art: z.literal("neu"), schluessel: kennung, beschreibung: text("Beschreibung", BESCHREIBUNG_MAX), schadensstelle: text("Schadensstelle", STELLE_MAX).default(""),
  einschaetzung: z.enum(EINSCHAETZUNGEN, { error: "Wähl eine Einschätzung." }), fotos: anzahlFotos.default(0),
});
const bekannterMangel = z.object({ art: z.literal("bekannt"), schluessel: kennung, meldungId: kennung, beobachtung: text("Was hast du gesehen?", BESCHREIBUNG_MAX).default(""), fotos: anzahlFotos.default(0) });

export const mangelEintrag = z.discriminatedUnion("art", [
  neuerMangel,
  bekannterMangel,
  z.object({ art: z.literal("gesperrt"), schluessel: kennung, meldungId: kennung }),
]);

const KM = "Gib den Kilometerstand als ganze Zahl bis 9.999.999 an.";
const ZU_VIELE = `Auf einmal gehen höchstens ${MAX_MAENGEL} Mängel. Melde die übrigen danach.`;

/** Ohne Angabe technisch: ein Telefon, das noch die Fassung vor dem Fuhrparkcheck offen hat, schickt keine Art. */
const checkArt = z.enum(CHECK_ARTEN).default("technisch");

export const checkEingabe = z.object({
  art: checkArt,
  stammId: kennung,
  vorgangId: kennung,
  name: text("Name", NAME_MAX),
  km: z.number({ error: KM }).int(KM).min(0, KM).max(9_999_999, KM).nullable().default(null),
  kmNiedrigerBestaetigt: z.boolean().default(false),
  bemerkung: text("Bemerkung", BEMERKUNG_MAX).default(""),
  punkte: z.array(z.object({
    punkt: kennung,
    ergebnis: z.enum(ERGEBNISSE),
    begruendung: text("Begründung", BEGRUENDUNG_MAX).optional(),
    stufe: z.enum(FUELLSTUFEN).optional(),
    maengel: z.array(mangelEintrag).max(MAX_MAENGEL, ZU_VIELE).default([]),
  })).max(300),
  frei: z.array(mangelEintrag).max(MAX_MAENGEL, ZU_VIELE).default([]),
});

export const sperrEingabe = z.object({
  art: checkArt,
  stammId: kennung,
  vorgangId: kennung,
  name: text("Name", NAME_MAX),
  punkt: kennung.nullable().default(null),
  beschreibung: text("Beschreibung", BESCHREIBUNG_MAX),
  schadensstelle: text("Schadensstelle", STELLE_MAX).default(""),
  fotos: anzahlFotos.default(0),
});

/** Mangel direkt melden (Etappe 3): mindestens ein Punkt, jeder neu oder eine Ergänzung. */
export const direktEingabe = z.object({
  stammId: kennung,
  vorgangId: kennung,
  name: text("Name", NAME_MAX),
  eintraege: z.array(z.object({
    punkt: kennung.nullable().default(null),
    mangel: z.discriminatedUnion("art", [neuerMangel, bekannterMangel]),
  })).min(1, "Wähl mindestens einen Punkt.").max(MAX_MAENGEL, ZU_VIELE),
});
const _vertragDirekt: Gleich<z.output<typeof direktEingabe>, DirektEingabe> = true;
void _vertragDirekt;

const _vertragCheck: [Gleich<z.output<typeof checkEingabe>, CheckEingabe>, Gleich<z.output<typeof sperrEingabe>, SperrEingabe>] = [true, true];
void _vertragCheck;
