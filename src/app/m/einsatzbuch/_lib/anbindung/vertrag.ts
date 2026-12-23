/**
 * Drahtvertrag zwischen Suite und Desktop-App (Plan Stufe 5, Tabelle „Schnittstellen“). Diese
 * Schemas sind maßgeblich; die Beispiele unter `vertrag/*.json` prüft `vertrag.test.ts` gegen sie,
 * und der Rust-Kern liest dieselben Dateien mit `deny_unknown_fields`. Deshalb ist jedes Objekt
 * `.strict()`, und kein Antwortschema formt Werte um. Zeitpunkte tragen immer einen Offset.
 */
import { z } from "zod";
import { cekSchema, istEchterZeitpunkt, kopfSchema, umschlagSchema } from "../reader/pruefung";
import { ausBase64 } from "../kern/bytes";
import { GEHEIMNIS } from "./token";

const geheimnis = z.string().regex(GEHEIMNIS);
const zeitpunkt = z.string().refine(istEchterZeitpunkt, "kein Zeitpunkt mit Offset");
const art = z.enum(["echt", "test"]);
const hex = (n: number) => z.string().regex(new RegExp(`^[0-9a-f]{${n}}$`));

export const tauschAnfrage = z.object({
  code: geheimnis,
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
}).strict();

const einrichtungswunsch = z.object({ art, name: z.string().min(1).max(60), ersetzen: z.boolean() }).strict();

export const tauschAntwort = z.object({
  sitzungstoken: geheimnis,
  name: z.string(),
  ablauf: zeitpunkt,
  rechnerId: z.string().nullable(),
  einrichtung: einrichtungswunsch.nullable(),
}).strict();
export type TauschAntwort = z.infer<typeof tauschAntwort>;

export const einrichtenAnfrage = z.object({ art, name: z.string().trim().min(1).max(60) }).strict();

export const stammdatenpaketSchema = z.object({
  version: z.number().int().min(0),
  stammdaten: z.object({
    fahrzeuge: z.array(z.object({ id: z.string(), typ: z.string(), kennung: z.string(), ruf: z.string(), standort: z.string() }).strict()),
    personal: z.array(z.object({ id: z.string(), name: z.string(), quali: z.string(), ov: z.string() }).strict()),
    stichworte: z.array(z.object({ name: z.string(), items: z.array(z.string()) }).strict()),
  }).strict(),
  fristMinuten: z.number().int().min(1).max(120),
  besatzung: z.boolean(),
  zeitzone: z.string().min(1),
  bereitschaft: z.string(),
}).strict();
export type Stammdatenpaket = z.infer<typeof stammdatenpaketSchema>;

export const einrichtenAntwort = z.object({
  rechnerId: z.string().min(1),
  art,
  name: z.string(),
  geraeteToken: geheimnis,
  oeffentlichSpki: z.string().min(1),
  schluesselId: hex(16),
  paket: stammdatenpaketSchema,
  eingerichtetAm: zeitpunkt,
  eingerichtetVon: z.string(),
}).strict();
export type EinrichtenAntwort = z.infer<typeof einrichtenAntwort>;

/**
 * `GET schluessel/quantensicher` (IDA-481): der öffentliche ML-KEM-768-Teil des Suite-Schlüssels,
 * mit dem der Rechner Umschläge v2 (hybrid) versiegelt. Eigene Schnittstelle statt eines Felds im
 * Stammdatenpaket: das Paket ist in Rust `deny_unknown_fields`, ein neues Feld bräche jede
 * ausgelieferte App. `schluesselId` nennt das Paar, zu dem der Teil gehört; der Rechner nimmt ihn
 * nur, wenn sie zu seiner eigenen passt.
 */
export const quantenteilAntwort = z.object({
  schluesselId: hex(16),
  mlkemOeffentlich: z.string().refine((s) => { try { return ausBase64(s).length === 1184; } catch { return false; } }),
}).strict();
export type QuantenteilAntwort = z.infer<typeof quantenteilAntwort>;

/** Suchlage zählt ihre Einsätze ganzzahlig; eine andere Kennung fände sie nie (404 schlösse die Meldung). */
const umsystemVerweis = z.object({ system: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), id: z.string().min(1).max(80) }).strict()
  .refine((v) => v.system !== "suchlage" || /^[1-9]\d{0,15}$/.test(v.id), { message: "Suchlage-Einsätze haben eine Zahl als Kennung.", path: ["id"] });

/**
 * `umsysteme` (IDA-359): die Einsätze der Umsysteme, die der Block nennt. Die Suite sperrt sie dort
 * und bietet sie keinem Rechner mehr an. Ohne Verknüpfung fehlt der Schlüssel; ein Rechner vor
 * IDA-359 schickt ihn nie.
 */
export const ankerAnfrage = z.object({
  block: z.number().int().min(1).max(10_000),
  hash: hex(64),
  umsysteme: z.array(umsystemVerweis).min(1).max(10).optional(),
}).strict();

/**
 * Abfrage von `GET /api/anker?erster=<hash>` (Entscheidung 5): `erster` ist der Hash von Block 1
 * der Kette, deren Anker gesucht ist — er macht die Kette erkennbar, damit die Anker einer
 * älteren, verlorenen Kette nicht mitzählen.
 */
export const kettenankerAbfrage = z.object({ erster: hex(64) }).strict();

/**
 * Antwort von `GET /api/anker` (Entscheidung 5): der höchste Suite-Anker der Kette mit dem
 * Block-1-Hash `erster`, oder `null` ohne einen. Anders als `ankerAnfrage` ohne Obergrenze auf
 * `block` — die Kette kann inzwischen weiter sein, als `POST anker` je gesehen hat.
 */
export const kettenankerAntwort = z.object({
  anker: z.object({ block: z.number().int().min(1), hash: hex(64) }).strict().nullable(),
}).strict();
export type KettenankerAntwort = z.infer<typeof kettenankerAntwort>;

export const sicherungAnfrage = z.object({ erstellt: zeitpunkt }).strict();

/**
 * Ein Einsatz eines Umsystems zur Auswahl im Formular (IDA-359). `system`, `id` und `name` sind
 * genau der Schnappschuss, den der Rechner versiegelt (`umsysteme` im Einsatzformat, Grenzen wie
 * im Reader). `beginn`/`ende` belegen leere Zeitfelder vor; `ende` ist `null`, solange er läuft.
 */
export const umsystemEinsatzAuswahl = z.object({
  system: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  id: z.string().min(1).max(80),
  name: z.string().max(200),
  ort: z.string().max(200).nullable(),
  beginn: zeitpunkt.nullable(),
  ende: zeitpunkt.nullable(),
}).strict();
export type UmsystemEinsatzAuswahl = z.infer<typeof umsystemEinsatzAuswahl>;

/** Antwort von `GET /api/umsysteme`: alle verbundenen Umsysteme zusammen, ohne Verbindung leer. */
export const umsystemeAntwort = z.object({ einsaetze: z.array(umsystemEinsatzAuswahl).max(200) }).strict();
export type UmsystemeAntwort = z.infer<typeof umsystemeAntwort>;

/**
 * Antwort von `GET /api/adressen?plz=…` (IDA-480): Orte und Straßen einer Postleitzahl für die
 * Vorschläge im Formular. `ort` einer Straße ist einer der `orte`. Eine unbekannte Postleitzahl
 * liefert zwei leere Listen.
 */
export const adressenAntwort = z.object({
  plz: z.string().regex(/^\d{5}$/),
  orte: z.array(z.string().min(1).max(200)).max(200),
  strassen: z.array(z.object({ name: z.string().min(1).max(200), ort: z.string().min(1).max(200) }).strict()).max(5000),
}).strict();
export type AdressenAntwort = z.infer<typeof adressenAntwort>;

/**
 * Kopf und Umschlag so streng wie im Reader (`exportinhaltSchema`). Bewusst ohne `.max(200)`:
 * mehr als 200 Einträge sind `413 zu_viele` (`gibFrei`), keine `400 validation_error`.
 */
export const freigabeAnfrage = z.array(z.object({ kopf: kopfSchema, umschlag: umschlagSchema }).strict()).min(1);

export const freigabeAntwort = z.array(z.object({ block: z.number().int().min(1), cek: cekSchema }).strict());

/**
 * Fehlerkörper: `{ error: { code, message } }`, dazu höchstens die Zusatzfelder, die der Rust-Kern
 * kennt (`Fehlerkoerper` in `kern/src/vertrag.rs`). Ein neues Zusatzfeld braucht beide Seiten.
 */
export const fehlerKoerper = z.object({
  error: z.object({ code: z.string().min(1), message: z.string() }).strict(),
  erwartet: z.string().optional(),
  eingerichtetAm: zeitpunkt.optional(),
  eingerichtetVon: z.string().optional(),
  feld: z.string().optional(),
  eintrag: z.string().optional(),
}).strict();

export function fehler(status: number, code: string, message: string, extra?: Record<string, unknown>): Response {
  return Response.json({ ...extra, error: { code, message } }, { status });
}
