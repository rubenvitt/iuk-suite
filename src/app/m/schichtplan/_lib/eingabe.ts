/**
 * Die Eingaben der Planungsseite, geprüft auf dem Server (jede Action parst neu, nie dem Client
 * glauben). Zeiten sind Millisekunden in der Suite-Zone, schon auf das Raster (`RASTER_MIN`) gerastet.
 */
import { z } from "zod";
import "@/core/formular/fehler";
import { einsatzAus } from "./einsatz";
import { MAX_ANFORDERUNGEN, MIN_SCHICHT_MIN, MINUTE, RASTER_MIN, STUNDE } from "./typen";

const text = (max: number, feld: string, meldung: string) => z.string().trim().min(1, meldung).max(max, `${feld} darf höchstens ${max} Zeichen lang sein.`);
const frei = (max: number, feld: string) => z.string().trim().max(max, `${feld} darf höchstens ${max} Zeichen lang sein.`);
const imRaster = (ms: number) => ms % (RASTER_MIN * MINUTE) === 0;
const zeitpunkt = z.number({ error: "Bitte Beginn und Ende wählen." }).int().refine(imRaster, `Bitte Beginn und Ende auf ${RASTER_MIN} Minuten genau angeben.`);

/** Ein Planungszeitraum ist höchstens zwei Wochen lang — eine Lage darüber hinaus plant man neu. */
export const MAX_ZEITRAUM = 14 * 24 * STUNDE;

export const qualiSchema = z.object({
  kurz: text(40, "Die Qualifikation", "Bitte eine Qualifikation angeben."),
  name: text(120, "Die Qualifikation", "Bitte eine Qualifikation angeben."),
});

const DIENST = "„Höchstens im Dienst“ muss zwischen 1 und 24 Stunden liegen.";
const RUHE = "„Mindestens Ruhe“ muss zwischen 0 und 24 Stunden liegen.";

export const planungEingabe = z.object({
  name: text(120, "Der Name", "Bitte einen Namen eingeben."),
  art: z.enum(["veranstaltung", "lage"]),
  ort: frei(120, "Der Ort").default(""),
  von: zeitpunkt,
  bis: zeitpunkt,
  maxDienstMin: z.number().int().min(60, DIENST).max(24 * 60, DIENST),
  minRuheMin: z.number().int().min(0, RUHE).max(24 * 60, RUHE),
  /** Die Veranstaltung (IDA-415); ob es sie gibt, prüft die Action über die Bereitstellung des Moduls. */
  veranstaltungId: z.string().min(1).max(64).nullable().default(null),
  /** Link oder Nummer des Einsatzes in Lifeline Hub (IDA-416); leer = keiner. */
  einsatz: z.string().trim().max(500, "Der Link zum Einsatz darf höchstens 500 Zeichen lang sein.").default("")
    .refine((t) => t === "" || einsatzAus(t) !== null, "Das ist kein Einsatz aus Lifeline Hub. Bitte den Link aus der Adresszeile (…/einsaetze/42) oder nur die Nummer eintragen."),
}).superRefine((p, ctx) => {
  if (p.bis <= p.von) ctx.addIssue({ code: "custom", path: ["bis"], message: "Das Ende muss nach dem Beginn liegen." });
  else if (p.bis - p.von < MIN_SCHICHT_MIN * MINUTE) ctx.addIssue({ code: "custom", path: ["bis"], message: `Der Zeitraum muss mindestens ${MIN_SCHICHT_MIN} Minuten lang sein.` });
  else if (p.bis - p.von > MAX_ZEITRAUM) ctx.addIssue({ code: "custom", path: ["bis"], message: "Der Zeitraum darf höchstens 14 Tage lang sein." });
});
export type PlanungEingabe = z.infer<typeof planungEingabe>;

const ANZAHL = "Je Qualifikation sind 1 bis 50 Personen möglich.";

export const einheitEingabe = z.object({
  art: z.enum(["abschnitt", "fahrzeug"]),
  name: text(80, "Der Name", "Bitte einen Namen eingeben."),
  fahrzeugId: z.string().min(1).max(64).nullable().default(null),
  kenner: frei(40, "Die Kennung").nullable().default(null),
  schichtMin: z.number().int().min(MIN_SCHICHT_MIN, `Eine Schicht dauert mindestens ${MIN_SCHICHT_MIN} Minuten.`).max(24 * 60, "Eine Schicht dauert höchstens 24 Stunden.").refine((m) => m % RASTER_MIN === 0, `Bitte die Schichtlänge in Schritten von ${RASTER_MIN} Minuten wählen.`),
  soll: z.number().int().min(1, "Die Soll-Besetzung muss mindestens 1 sein.").max(50, "Die Soll-Besetzung darf höchstens 50 sein."),
  anforderungen: z.array(z.object({ quali: qualiSchema, anzahl: z.number().int().min(1, ANZAHL).max(50, ANZAHL) })).max(MAX_ANFORDERUNGEN, `Bitte höchstens ${MAX_ANFORDERUNGEN} Qualifikationen fordern.`).default([]),
  /** Beim Ändern: alle Schichten der Einheit nach der neuen Länge neu aufteilen (Einteilungen gehen verloren). */
  neuAufteilen: z.boolean().default(false),
});
export type EinheitEingabe = z.infer<typeof einheitEingabe>;

export const schichtZeitEingabe = z.object({ von: zeitpunkt, bis: zeitpunkt }).refine((s) => s.bis > s.von, { path: ["bis"], message: "Das Ende muss nach dem Beginn liegen." })
  .refine((s) => s.bis - s.von >= MIN_SCHICHT_MIN * MINUTE, { path: ["bis"], message: `Eine Schicht dauert mindestens ${MIN_SCHICHT_MIN} Minuten.` })
  .refine((s) => s.bis - s.von <= 24 * STUNDE, { path: ["bis"], message: "Eine Schicht dauert höchstens 24 Stunden." });
export type SchichtZeitEingabe = z.infer<typeof schichtZeitEingabe>;

export const tempHelferEingabe = z.object({
  vorname: text(80, "Der Vorname", "Bitte einen Vornamen eingeben."),
  nachname: text(80, "Der Nachname", "Bitte einen Nachnamen eingeben."),
  telefon: frei(40, "Die Telefonnummer").default(""),
  organisation: frei(120, "Die Organisation").default(""),
  qualifikationen: z.array(qualiSchema).max(20, "Bitte höchstens 20 Qualifikationen angeben.").default([]),
});
export type TempHelferEingabe = z.infer<typeof tempHelferEingabe>;

export const idSchema = z.string().min(1).max(64);
export const quelleSchema = z.enum(["stamm", "temp"]);
