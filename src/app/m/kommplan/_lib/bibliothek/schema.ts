import { z } from "zod";
import { GRENZE, kontaktSchema, LAENGE, VERBINDUNGS_ARTEN } from "../plan/schema";

/**
 * Eingaben der Bibliothek (Entscheidungen 11, 12) — dieselben Feldgrenzen wie im Plan (`LAENGE`), damit eine
 * Kopie nie an einem Schemafehler des Plans scheitert. `id: null` heißt „neu".
 */
export const BIB_GRENZE = { eintraege: 2000, notiz: 500, import: 500 } as const;
const leerZuNull = (v: unknown) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v);
const zuLang = (was: string, laenge: number) => `${was} darf höchstens ${laenge} Zeichen lang sein.`;
const pflicht = (was: string, laenge: number, leer: string) => z.string({ error: leer }).trim().min(1, leer).max(laenge, zuLang(was, laenge));
const frei = (was: string, laenge: number) => z.preprocess(leerZuNull, z.string().max(laenge, zuLang(was, laenge)).nullable());
const id = z.string().min(1).max(64).nullable();
const notiz = frei("Die Notiz", BIB_GRENZE.notiz);
const zeichen = z.preprocess(leerZuNull, z.string().max(80, "Dieses Zeichen gibt es nicht. Wähl bitte ein anderes.").nullable());

export const bibStelleSchema = z.object({
  id, titel: pflicht("Der Titel", LAENGE.titel, "Bitte einen Titel eintragen."), zeichen, leiter: frei("Der Name des Leiters", LAENGE.leiter),
  kontakte: z.array(kontaktSchema).max(GRENZE.kontakte, `Eine Stelle darf höchstens ${GRENZE.kontakte} Kontakte haben.`)
    .transform((k) => k.filter((x) => x.wert.trim() !== "")),
  notiz,
}).strict();
export const bibEinheitSchema = z.object({
  id, typ: pflicht("Der Typ", LAENGE.typ, "Bitte einen Typ eintragen."), rufname: pflicht("Der Rufname", LAENGE.rufname, "Bitte einen Rufnamen eintragen."), zeichen, notiz,
}).strict();
export const bibVerbindungSchema = z.object({
  id, art: z.enum(VERBINDUNGS_ARTEN, { error: "Bitte eine Art wählen." }), bezeichnung: pflicht("Die Bezeichnung", LAENGE.bezeichnung, "Bitte eine Bezeichnung eintragen."), notiz,
}).strict();
export const bibImportSchema = z.array(z.object({
  typ: pflicht("Der Typ", LAENGE.typ, "Bitte einen Typ eintragen."), rufname: pflicht("Der Rufname", LAENGE.rufname, "Bitte einen Rufnamen eintragen."), notiz,
  zeichen: zeichen.optional(),
}).strict()).min(1, "Die Liste ist leer.").max(BIB_GRENZE.import, `Auf einmal lassen sich höchstens ${BIB_GRENZE.import} Zeilen übernehmen. Teil die Liste bitte auf.`);
export const bibVerbindungsImportSchema = z.array(z.object({
  art: z.enum(VERBINDUNGS_ARTEN, { error: "Bitte eine Art wählen." }), bezeichnung: pflicht("Die Bezeichnung", LAENGE.bezeichnung, "Bitte eine Bezeichnung eintragen."),
}).strict()).min(1, "Der Plan hat keine Verbindungen.").max(BIB_GRENZE.import, `Auf einmal lassen sich höchstens ${BIB_GRENZE.import} Zeilen übernehmen. Teil die Liste bitte auf.`);
export const bibLoeschSchema = z.object({ art: z.enum(["stelle", "einheit", "verbindung"]), id: z.string().min(1).max(64) }).strict();
