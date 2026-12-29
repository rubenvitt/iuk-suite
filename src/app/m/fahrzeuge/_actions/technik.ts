"use server";

/**
 * Server Actions für Einsatzbereitschaft und Meldungen (IDA-490) und den Hallenplan (IDA-492). Beides darf jede Person mit Zugang zum
 * Modul, nicht nur Modul-Admins (`requireFahrzeugeZugangAktion`); Fuhrparkcheck und Hallenplan nur mit Verwaltungsrecht. Muster wie `akte.ts`: Riegel, Eingaben
 * als `unknown` durch zod, Schreiben im Audit-Kontext, erwartbare Fehler als Satz. Zu welchem Fahrzeug eine
 * Meldung gehört, löst `_lib/technik/daten.ts` aus der Datenbank auf.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditActor, withAuditContext } from "@/core/audit/server";
import { getDb } from "../_db/client";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { heute } from "../_lib/akte/heute";
import { NichtGefunden } from "../_lib/daten";
import { setzeStellplatz, speicherePlan } from "../_lib/halle/daten";
import { planEingabe, stellplatzEingabe } from "../_lib/halle/regeln";
import { bearbeiteMeldung, setzeEinsatz, setzeWerkstatt, TechnikFehler } from "../_lib/technik/daten";
import { einsatzEingabe, meldungEingabe } from "../_lib/technik/eingabe";
import { setzeTermin, speichereZusatz } from "../_lib/technik/fuhrpark";
import { terminEingabe, zusatzEingabe } from "../_lib/technik/fuhrparkRegeln";
import { anzeigeName, requireFahrzeugeVerwaltenAktion, requireFahrzeugeZugangAktion, type Viewer } from "../_lib/zugang";

const idSchema = z.string().min(1).max(64);

async function ausfuehren<E>(
  id: unknown, schema: z.ZodType<E>, eingabe: unknown, schreiben: (id: string, e: E, viewer: Viewer) => void, riegel: () => Promise<Viewer> = requireFahrzeugeZugangAktion,
): Promise<ActionErgebnis> {
  const viewer = await riegel();
  const kennung = idSchema.safeParse(id);
  if (!kennung.success) return { ok: false, fehler: "Diesen Eintrag gibt es nicht mehr. Lad die Seite neu." };
  const e = schema.safeParse(eingabe);
  if (!e.success) return { ok: false, fehler: "Bitte die markierten Felder prüfen.", feldFehler: zodFehler(e.error) ?? undefined };
  return withAuditContext({ actor: auditActor(viewer) }, async () => {
    try {
      schreiben(kennung.data, e.data, viewer);
    } catch (f) {
      if (f instanceof TechnikFehler) return { ok: false, fehler: f.message, ...(f.feld ? { feldFehler: { [f.feld]: f.message } } : {}) };
      if (f instanceof NichtGefunden) return { ok: false, fehler: f.message };
      throw f;
    }
    revalidatePath("/m/fahrzeuge", "layout");
    return { ok: true };
  });
}

/** Einsatzbereitschaft setzen; `name` steht im Wechsel, vorbelegt mit dem Namen aus der Anmeldung. */
export async function einsatzSetzenAction(fahrzeugId: unknown, eingabe: unknown): Promise<ActionErgebnis> {
  return ausfuehren(fahrzeugId, einsatzEingabe, eingabe, (id, e) => { setzeEinsatz(getDb(), id, e); });
}

/** In die Werkstatt (`true`) oder zurück (`false`); der Status darunter bleibt. */
export async function werkstattSetzenAction(fahrzeugId: unknown, drin: unknown): Promise<ActionErgebnis> {
  return ausfuehren(fahrzeugId, z.boolean(), drin, (id, d) => { setzeWerkstatt(getDb(), id, d); });
}

/** Meldung bearbeiten: Status, Zuständig, Notizen, Maßnahme. Der Verlauf trägt den Namen aus der Anmeldung. */
export async function meldungBearbeitenAction(meldungId: unknown, eingabe: unknown): Promise<ActionErgebnis> {
  return ausfuehren(meldungId, meldungEingabe, eingabe, (id, e, viewer) => { bearbeiteMeldung(getDb(), id, e, anzeigeName(viewer), heute()); });
}

/** Den ersten Termin des Fuhrparkchecks setzen. */
export async function fuhrparkTerminAction(fahrzeugId: unknown, eingabe: unknown): Promise<ActionErgebnis> {
  return ausfuehren(fahrzeugId, terminEingabe, eingabe, (id, e) => { setzeTermin(getDb(), id, e.termin); }, requireFahrzeugeVerwaltenAktion);
}

/** Die eigenen Kategorien und Prüfpunkte des Fuhrparkchecks speichern. */
export async function fuhrparkZusatzAction(fahrzeugId: unknown, eingabe: unknown): Promise<ActionErgebnis> {
  return ausfuehren(fahrzeugId, zusatzEingabe, eingabe, (id, e) => { speichereZusatz(getDb(), id, e.kategorien); }, requireFahrzeugeVerwaltenAktion);
}

/** Eine Halle speichern; eine neue bringt ihre Kennung mit. Ohne Teile fällt sie weg. */
export async function hallenplanSpeichernAction(planId: unknown, eingabe: unknown): Promise<ActionErgebnis> {
  return ausfuehren(planId, planEingabe, eingabe, (id, e) => { speicherePlan(getDb(), id, e); }, requireFahrzeugeVerwaltenAktion);
}

/** Ein Fahrzeug auf einen Stellplatz stellen oder herunternehmen (`null`). */
export async function stellplatzSetzenAction(fahrzeugId: unknown, ziel: unknown): Promise<ActionErgebnis> {
  return ausfuehren(fahrzeugId, stellplatzEingabe, ziel, (id, z) => { setzeStellplatz(getDb(), id, z); }, requireFahrzeugeVerwaltenAktion);
}
