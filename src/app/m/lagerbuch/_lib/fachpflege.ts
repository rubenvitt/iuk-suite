/**
 * IDA-538 — DIE TATEN DER FACHPFLEGE, geteilt von der Action (`_actions/faecher.ts`) und den
 * Client-Inseln (`_ui/fachblatt/`). Kein "use client" und nichts Serverseitiges (Falle 6).
 */
import { z } from "zod";
import { SOLL_HOECHST } from "./domain/sollBereich";
import { istGueltigerEigener, TASCHEN_UMRISSE, UMRISSE, type EigenerUmriss } from "./domain/grundriss";

const Id = z.string().min(1);
const FachName = z.string().trim().min(1, "Der Name fehlt.").max(80, "Der Name ist zu lang.");
const Menge = z.number().int("Nur ganze Zahlen.").min(1, "Mindestens 1.").max(SOLL_HOECHST, `Höchstens ${SOLL_HOECHST}.`);
const Feld = z.number().int().min(-100).max(100);

export const EigenerUmrissSchema = z.custom<EigenerUmriss>(istGueltigerEigener, "Diesen Umriss gibt es nicht.");

export const ZielSchema = z.object({ art: z.enum(["einheit", "vorlage"]), id: Id });
export type Ziel = z.infer<typeof ZielSchema>;

export const TatSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("fach-neu"), tasche: FachName.optional() }),
  z.object({ art: z.literal("fach-name"), fach: FachName, name: FachName }),
  z.object({ art: z.literal("fach-weg"), fach: FachName }),
  z.object({ art: z.literal("fach-folge"), faecher: z.array(FachName).min(1).max(200) }),
  z.object({ art: z.literal("rundgang") }),
  z.object({ art: z.literal("kasten"), fach: FachName, kasten: z.object({ x: Feld, y: Feld, breite: Feld, hoehe: Feld }) }),
  z.object({ art: z.literal("umriss"), umriss: z.union([z.enum(UMRISSE), EigenerUmrissSchema]) }),
  z.object({ art: z.literal("tasche-neu"), fach: FachName, umriss: z.enum(TASCHEN_UMRISSE) }),
  z.object({ art: z.literal("tasche-umriss"), fach: FachName, umriss: z.union([z.enum(TASCHEN_UMRISSE), EigenerUmrissSchema]) }),
  z.object({ art: z.literal("tasche-weg"), fach: FachName }),
  z.object({ art: z.literal("tasche-aus"), faecher: z.array(FachName).min(1).max(200), name: FachName, umriss: z.enum(TASCHEN_UMRISSE) }),
  z.object({ art: z.literal("fach-umhaengen"), faecher: z.array(FachName).min(1).max(200), tasche: FachName.nullable() }),
  z.object({ art: z.literal("nur-hier") }),
  z.object({
    art: z.literal("soll"), id: Id, soll: Menge.optional(), sollMax: Menge.nullable().optional(), immerZaehlen: z.boolean().optional(),
  }),
  z.object({ art: z.literal("dazu"), fach: FachName, artikelId: Id }),
  z.object({ art: z.literal("dazu-neu"), fach: FachName, name: z.string().trim().min(1, "Der Name fehlt.").max(120, "Der Name ist zu lang.") }),
  z.object({ art: z.literal("streichen"), id: Id }),
  z.object({ art: z.literal("folge"), ids: z.array(Id).min(1).max(500) }),
  z.object({
    art: z.literal("legen"), fach: FachName.nullable(),
    dinge: z.array(z.object({ art: z.enum(["soll", "geraet", "bz", "flasche", "plombe"]), id: Id })).min(1).max(500),
  }),
  z.object({ art: z.literal("angleichen"), templatePositionId: Id.optional() }),
  z.object({ art: z.literal("fuer-alle"), ids: z.array(Id).min(1).max(500) }),
  z.object({ art: z.literal("uebertragen") }),
  z.object({ art: z.literal("verbinden"), einheiten: z.array(Id).min(1).max(200) }),
]);
export type Tat = z.infer<typeof TatSchema>;

export const FachpflegeSchema = z.object({ ziel: ZielSchema, tat: TatSchema, nach: z.string().uuid().optional() });

export type FachpflegeErgebnis = {
  /** Die Kennung für „Rückgängig", `null`, wenn sich nichts geändert hat. */
  zurueck: string | null;
  /** Die Zeilen, die jetzt von der Vorlage abweichen und sich für alle übernehmen ließen. */
  fuerAlle: string[];
  /** Name des neuen oder umbenannten Fachs, der neuen Tasche. */
  fach: string | null;
};
