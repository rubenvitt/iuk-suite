"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { lagerorte, newId } from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { HANDLAGER_ID, istLagerId, LAGER_IDS } from "../_lib/konstanten";
import { lagerAus } from "../_lib/lesepfade/lager";
import {
  istNamensKollision,
  NAME_VERGEBEN,
  schrankNameVergeben,
} from "../_lib/schrankName";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { etikettOrt } from "../_lib/lesepfade/ortEtiketten";
import { stelleOrtCodeSicher } from "../_lib/schreibpfade/ortCodes";
import { pruefSatz, SEITE_VERALTET } from "@/core/formular/fehler";

const LAGERORTE_PFAD = "/m/lagerbuch/verwaltung/lagerorte";
const ARTIKEL_PFAD = "/m/lagerbuch/verwaltung/artikel";

function validierungsFehler(e: unknown): Extract<ActionErgebnis, { ok: false }> {
  const feldFehler = zodFehler(e);
  return {
    ok: false,
    fehler: pruefSatz(feldFehler),
    ...(feldFehler ? { feldFehler } : {}),
  };
}

/**
 * DRK-367 — der Satz steht am FELD und daneben. Beide Formulare reichen
 * `feldFehler.name` an die Eingabe durch (`schrankWerte.ts`), und ein Fehler
 * ohne Feldmarkierung liesse die Person raten, welches der drei Felder gemeint
 * ist.
 */
function nameVergebenFehler(): Extract<ActionErgebnis, { ok: false }> {
  return { ok: false, fehler: NAME_VERGEBEN, feldFehler: { name: NAME_VERGEBEN } };
}

const SchrankSchema = z.object({
  name: z.string().trim().min(1, "Der Name fehlt."),
  zugangshinweis: z.string().trim().optional(),
  sortierung: z.coerce.number().int("Die Reihenfolge muss eine ganze Zahl sein.").default(0),
});

/** IDA-450: ein neuer Schrank nennt sein Lager; ohne Angabe der Handlager (Verhalten davor). */
const NeuSchrankSchema = SchrankSchema.extend({
  lagerId: z.enum(LAGER_IDS).default(HANDLAGER_ID),
});

export async function createSchrank(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    let v: z.output<typeof NeuSchrankSchema>;
    try {
      v = NeuSchrankSchema.parse(eingabe);
    } catch (e) {
      return validierungsFehler(e);
    }
    if (!lagerAus(db, v.lagerId)) return { ok: false, fehler: "Dieses Lager gibt es nicht." };

    if (schrankNameVergeben(db, v.lagerId, v.name)) return nameVergebenFehler();

    const id = newId();
    try {
      db.insert(lagerorte).values({
        id,
        name: v.name,
        typ: "lager",
        kennung: null,
        aktiv: true,
        // Ein Schrank haengt IMMER an einem Lager (IDA-450: Handlager oder
        // Bund-Lager), nie an einem anderen Schrank oder einer Einheit.
        parentId: v.lagerId,
        // Leerstring heisst „kein Hinweis" und wird zu null: ein leerer String
        // renderte spaeter ein leeres Hinweis-Abzeichen.
        zugangshinweis: v.zugangshinweis || null,
        sortierung: v.sortierung,
      }).run();
    } catch (e) {
      if (istNamensKollision(e)) return nameVergebenFehler();
      return { ok: false, fehler: "Der Schrank konnte nicht angelegt werden. Versuch es bitte noch einmal." };
    }

    /*
     * IDA-295 — DER NEUE SCHRANK HAT SEINEN ORTSCODE, BEVOR JEMAND DIE
     * ORTSETIKETTEN OEFFNET. Dieselbe Form wie beim Anlegen einer Einheit
     * (`_actions/fahrzeuge.ts`, `createFahrzeug`): die Zeile kommt aus
     * `etikettOrt`, und weder die Abfrage noch die Ziehung duerfen den
     * angelegten Schrank zuruecknehmen — der Code ist die Beigabe, der Nachzug
     * beim Oeffnen der Ortsetiketten holt ihn sonst nach.
     */
    try {
      const ort = etikettOrt(db, id);
      if (ort) stelleOrtCodeSicher(db, ort, auditViewer.sub);
    } catch {
      // Siehe oben: der Schrank steht, der Code kommt beim naechsten Oeffnen.
    }

    revalidatePath(LAGERORTE_PFAD);
    revalidatePath(ARTIKEL_PFAD);
    return { ok: true, wert: { id } };
  });
}

/**
 * Findet einen Schrank — also einen Ort, der AN EINEM LAGER HAENGT (IDA-450:
 * Handlager oder Bund-Lager). Die Wurzeln selbst und jedes Fahrzeug fallen
 * durch: sie haben `parent_id IS NULL`.
 */
function findeSchrank(db: DB, id: string) {
  return db.select().from(lagerorte)
    .where(and(eq(lagerorte.id, id), inArray(lagerorte.parentId, [...LAGER_IDS])))
    .get();
}

const UpdateSchema = SchrankSchema.extend({ id: z.string().min(1) });

export async function updateSchrank(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {
    let v: z.output<typeof UpdateSchema>;
    try {
      v = UpdateSchema.parse(eingabe);
    } catch (e) {
      return validierungsFehler(e);
    }

    const schrank = findeSchrank(db, v.id);
    if (!schrank) return { ok: false, fehler: "Diesen Schrank gibt es nicht mehr. Lade die Seite neu." };

    // `v.id` als Ausnahme: ein Schrank, der seinen eigenen Namen behaelt und nur
    // die Reihenfolge aendert, kollidierte sonst mit sich selbst.
    if (schrankNameVergeben(db, schrank.parentId ?? HANDLAGER_ID, v.name, v.id)) return nameVergebenFehler();

    try {
      db.update(lagerorte)
        .set({ name: v.name, zugangshinweis: v.zugangshinweis || null, sortierung: v.sortierung })
        .where(eq(lagerorte.id, v.id))
        .run();
    } catch (e) {
      if (istNamensKollision(e)) return nameVergebenFehler();
      return { ok: false, fehler: "Der Schrank konnte nicht gespeichert werden. Versuch es bitte noch einmal." };
    }

    revalidatePath(LAGERORTE_PFAD);
    revalidatePath(ARTIKEL_PFAD);
    return { ok: true };
  });
}

const AktivSchema = z.object({ id: z.string().min(1), aktiv: z.boolean() });

/**
 * ⚠️ STILLLEGEN NIMMT KEINEN BESTAND WEG. Ein inaktiver Schrank bleibt im
 * Handlager-Bereich; sein Bestand zaehlt weiter und wird weiter entnommen.
 * Alles andere liesse beim Umraeumen Material verschwinden. „Inaktiv" heisst
 * allein: taucht in der Zugangsauswahl nicht mehr auf.
 */
export async function setSchrankAktiv(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {
    let v: z.output<typeof AktivSchema>;
    try {
      v = AktivSchema.parse(eingabe);
    } catch {
      return { ok: false, fehler: SEITE_VERALTET };
    }

    // Der Riegel deckt Wurzel UND Fahrzeug ab, weil beide `parent_id IS NULL`
    // tragen — eine ausdrueckliche Meldung ist trotzdem besser als „nicht
    // gefunden", weil der Handlager der haeufigere Fehlgriff ist.
    if (istLagerId(v.id)) {
      const name = v.id === HANDLAGER_ID ? "Das Handlager" : `Das ${lagerAus(db, v.id)?.name ?? "Lager"}`;
      return { ok: false, fehler: `${name} ist der feste Bezugspunkt jeder Buchung und kann nicht stillgelegt werden.` };
    }
    if (!findeSchrank(db, v.id)) return { ok: false, fehler: "Diesen Schrank gibt es nicht mehr. Lade die Seite neu." };

    try {
      db.update(lagerorte).set({ aktiv: v.aktiv }).where(eq(lagerorte.id, v.id)).run();
    } catch {
      return { ok: false, fehler: "Der Status des Schranks konnte nicht geändert werden. Versuch es bitte noch einmal." };
    }

    revalidatePath(LAGERORTE_PFAD);
    revalidatePath(ARTIKEL_PFAD);
    return { ok: true };
  });
}
