"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

/**
 * IDA-441 — FACHPLÄNE PFLEGEN: anlegen, umbenennen, löschen, Fächer mit Lage, Zuweisung an eine
 * Einheit.
 *
 * ⚠️ UMBENENNEN EINES FACHS ZIEHT DIE LABELS NACH, in EINER Transaktion: Soll-Positionen, Plomben,
 * BZ-Geräte, Geräte und Flaschen der Einheiten auf diesem Plan, dazu die Vorlagen-Positionen der
 * Vorlagen, an denen diese Einheiten hängen — sonst schriebe der nächste Vorlagen-Sync den alten
 * Namen zurück (`_lib/schreibpfade/templateSync.ts`). Hängt dieselbe Vorlage auch an einer Einheit
 * mit anderem Plan, bekommt jene den neuen Namen über den Sync und sieht ihn als „ohne Lage“, bis
 * ihr Plan nachzieht; das ist die sichere Richtung (die Lage fehlt, kein Fach verschwindet).
 *
 * ⚠️ LÖSCHEN EINES FACHS LÄSST DIE LABELS STEHEN. Sie verlieren nur die Lage und laufen im Check
 * hinter den Fächern mit Lage mit. Nichts geht verloren.
 */
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import {
  bzGeraete, fachplaene, faecher, geraete, lagerorte, newId, o2Flaschen, plomben, sollPositionen,
  templatePositionen,
} from "../_db/schema";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { fachSchluessel, SEITEN } from "../_lib/domain/laufweg";
import { eigenerPlanName, VORSCHLAG_ARTEN } from "../_lib/domain/eigenerPlan";
import { kastenKlemmen, UMRISSE } from "../_lib/domain/grundriss";
import { eigenerPlanVorschlaegeFuerEinheit } from "../_lib/lesepfade/fachplaene";
import { stammTypen } from "../_lib/stammTypen";
import { naechsteSortierung, REIHENFOLGE_VERALTET, vollstaendigeReihenfolge } from "../_lib/reihenfolge";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { pruefFehler } from "@/core/formular/fehler";

const LISTENPFAD = "/m/lagerbuch/verwaltung/fachplaene";
const NAME_VERGEBEN = "Diesen Namen gibt es schon. Wähl einen anderen.";
const FACH_VERGEBEN = "Dieses Fach gibt es in diesem Plan schon.";

type FehlerErgebnis = Extract<ActionErgebnis, { ok: false }>;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

function validierungsFehler(e: unknown): FehlerErgebnis {
  const feldFehler = zodFehler(e);
  return pruefFehler(feldFehler);
}
const festerFehler = (fehler: string): FehlerErgebnis => ({ ok: false, fehler });
const istEindeutigkeit = (e: unknown) => e instanceof Error && /UNIQUE constraint failed/.test(e.message);

function revalidate(planId?: string, einheiten: string[] = []) {
  revalidatePath(LISTENPFAD);
  if (planId) revalidatePath(verwaltungDetailPfadIntern("fachplaene", planId));
  revalidatePath("/m/lagerbuch/verwaltung/fahrzeuge");
  for (const id of einheiten) revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", id));
}

const NameSchema = z.string().trim().min(1, "Der Name fehlt.").max(80, "Der Name darf höchstens 80 Zeichen lang sein.");

const PlanSchema = z.object({ name: NameSchema });

export async function fachplanAnlegen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis<{ id: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    const geparst = PlanSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const id = newId();
    try {
      db.insert(fachplaene).values({ id, name: geparst.data.name, createdAt: new Date() }).run();
    } catch (e) {
      if (istEindeutigkeit(e)) return { ok: false, fehler: NAME_VERGEBEN, feldFehler: { name: NAME_VERGEBEN } };
      return festerFehler("Der Fachplan konnte nicht angelegt werden. Versuch es bitte noch einmal.");
    }
    revalidate(id);
    return { ok: true, wert: { id } };
  });
}

const UmbenennenSchema = z.object({ id: z.string().min(1), name: NameSchema });

export async function fachplanUmbenennen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = UmbenennenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    try {
      const r = db.update(fachplaene).set({ name: geparst.data.name })
        .where(eq(fachplaene.id, geparst.data.id)).run();
      if (r.changes === 0) return festerFehler("Diesen Fachplan gibt es nicht mehr. Lade die Seite neu.");
    } catch (e) {
      if (istEindeutigkeit(e)) return { ok: false, fehler: NAME_VERGEBEN, feldFehler: { name: NAME_VERGEBEN } };
      return festerFehler("Der Fachplan konnte nicht umbenannt werden. Versuch es bitte noch einmal.");
    }
    revalidate(geparst.data.id);
    return { ok: true };
  });
}

const IdSchema = z.object({ id: z.string().min(1) });

/**
 * Löscht einen Plan samt Fächern — nur, solange keine Einheit ihn nutzt. Ein eigener Plan (IDA-484)
 * nimmt seine Einheit mit zurück auf „kein Fachplan“; eine andere Einheit kann ihn nicht nutzen.
 */
export async function fachplanLoeschen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = IdSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const { id } = geparst.data;
    const eigenVon = db.select({ einheitId: fachplaene.einheitId }).from(fachplaene).where(eq(fachplaene.id, id)).get()?.einheitId ?? null;
    const genutzt = db.select({ id: lagerorte.id }).from(lagerorte).where(eq(lagerorte.fachplanId, id)).all()
      .filter((e) => e.id !== eigenVon);
    if (genutzt.length > 0) {
      return festerFehler(`Noch ${genutzt.length} ${genutzt.length === 1 ? "Einheit nutzt" : "Einheiten nutzen"} diesen Fachplan.`);
    }
    db.transaction((tx) => {
      if (eigenVon) tx.update(lagerorte).set({ fachplanId: null }).where(eq(lagerorte.fachplanId, id)).run();
      tx.delete(faecher).where(eq(faecher.fachplanId, id)).run();
      tx.delete(fachplaene).where(eq(fachplaene.id, id)).run();
    });
    revalidate(undefined, eigenVon ? [eigenVon] : []);
    return { ok: true };
  });
}

const FachSchema = z.object({
  fachplanId: z.string().min(1),
  id: z.string().min(1).optional(),
  name: NameSchema,
  seite: z.enum(SEITEN, { message: "Wähl die Seite, auf der das Fach liegt." }),
  reihenfolge: z.coerce.number().int("Die Reihenfolge muss eine ganze Zahl sein.").min(1, "Die Reihenfolge beginnt bei 1.").max(99, "Die Reihenfolge darf höchstens 99 sein."),
});

/**
 * Zieht ein Fach-Label an allen Stellen nach, die auf die Einheiten des Plans zeigen. Verglichen
 * wird in der Form von `fachSchluessel` (lower/trim wie am Index), damit „g1“ und „G1“ dasselbe
 * Fach treffen.
 */
function labelsNachziehen(tx: Tx, planId: string, alt: string, neu: string): string[] {
  const einheiten = tx.select({ id: lagerorte.id, templateId: lagerorte.templateId }).from(lagerorte)
    .where(eq(lagerorte.fachplanId, planId)).all();
  if (einheiten.length === 0) return [];
  const ids = einheiten.map((e) => e.id);
  const schluessel = fachSchluessel(alt);
  const trifft = (spalte: Parameters<typeof sql>[1]) => sql`lower(trim(${spalte})) = ${schluessel}`;
  tx.update(sollPositionen).set({ fachLabel: neu })
    .where(and(inArray(sollPositionen.fahrzeugId, ids), trifft(sollPositionen.fachLabel))).run();
  tx.update(plomben).set({ fachLabel: neu })
    .where(and(inArray(plomben.lagerortId, ids), isNotNull(plomben.fachLabel), trifft(plomben.fachLabel))).run();
  tx.update(bzGeraete).set({ fachLabel: neu })
    .where(and(inArray(bzGeraete.lagerortId, ids), isNotNull(bzGeraete.fachLabel), trifft(bzGeraete.fachLabel))).run();
  tx.update(geraete).set({ fachLabel: neu })
    .where(and(inArray(geraete.lagerortId, ids), isNotNull(geraete.fachLabel), trifft(geraete.fachLabel))).run();
  tx.update(o2Flaschen).set({ fachLabel: neu })
    .where(and(inArray(o2Flaschen.lagerortId, ids), isNotNull(o2Flaschen.fachLabel), trifft(o2Flaschen.fachLabel))).run();
  const vorlagen = [...new Set(einheiten.flatMap((e) => (e.templateId ? [e.templateId] : [])))];
  if (vorlagen.length > 0) {
    tx.update(templatePositionen).set({ fachLabel: neu })
      .where(and(inArray(templatePositionen.templateId, vorlagen), trifft(templatePositionen.fachLabel))).run();
  }
  return ids;
}

/** Legt ein Fach an oder ändert es (Name, Seite, Reihenfolge). */
export async function fachSpeichern(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis<{ id: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    const geparst = FachSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const plan = db.select({ id: fachplaene.id }).from(fachplaene).where(eq(fachplaene.id, v.fachplanId)).get();
    if (!plan) return festerFehler("Diesen Fachplan gibt es nicht mehr. Lade die Seite neu.");
    const id = v.id ?? newId();
    let einheiten: string[] = [];
    try {
      db.transaction((tx) => {
        if (v.id) {
          const alt = tx.select().from(faecher)
            .where(and(eq(faecher.id, v.id), eq(faecher.fachplanId, v.fachplanId))).get();
          if (!alt) throw new FachFehlt();
          // IDA-484: eine neue Seite legt das Fach dorthin; der gezogene Kasten gilt dann nicht mehr.
          const neueLage = alt.seite !== v.seite || alt.reihenfolge !== v.reihenfolge;
          tx.update(faecher).set({
            name: v.name, seite: v.seite, reihenfolge: v.reihenfolge,
            ...(neueLage ? { x: null, y: null, breite: null, hoehe: null } : {}),
          }).where(eq(faecher.id, v.id)).run();
          if (alt.name !== v.name) einheiten = labelsNachziehen(tx, v.fachplanId, alt.name, v.name);
        } else {
          // IDA-476: ein neues Fach kommt ans Ende des Laufwegs.
          const schritt = naechsteSortierung(tx.select({ schritt: faecher.schritt }).from(faecher)
            .where(eq(faecher.fachplanId, v.fachplanId)).all().map((f) => f.schritt));
          tx.insert(faecher).values({
            id, fachplanId: v.fachplanId, name: v.name, seite: v.seite, reihenfolge: v.reihenfolge, schritt,
          }).run();
        }
      });
    } catch (e) {
      if (e instanceof FachFehlt) return festerFehler("Dieses Fach gibt es nicht mehr. Lade die Seite neu.");
      if (istEindeutigkeit(e)) return { ok: false, fehler: FACH_VERGEBEN, feldFehler: { name: FACH_VERGEBEN } };
      return festerFehler("Das Fach konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }
    revalidate(v.fachplanId, einheiten);
    return { ok: true, wert: { id } };
  });
}

class FachFehlt extends Error {}

const OrdnenSchema = z.object({
  fachplanId: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1).max(200),
});

/**
 * IDA-476 — DER LAUFWEG EINES PLANS, frei geordnet (Ruben 14.12.2026). `ids` ist der ganze Plan in
 * der neuen Folge; Seite und Reihenfolge der Fächer bleiben, wie sie sind.
 */
export async function faecherOrdnen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = OrdnenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const vorhanden = db.select({ id: faecher.id }).from(faecher).where(eq(faecher.fachplanId, v.fachplanId)).all();
    if (!vollstaendigeReihenfolge(vorhanden.map((f) => f.id), v.ids)) return festerFehler(REIHENFOLGE_VERALTET);
    try {
      db.transaction((tx) => {
        v.ids.forEach((id, i) => tx.update(faecher).set({ schritt: i + 1 }).where(eq(faecher.id, id)).run());
      });
    } catch {
      return festerFehler("Die Reihenfolge konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }
    const einheiten = db.select({ id: lagerorte.id }).from(lagerorte)
      .where(eq(lagerorte.fachplanId, v.fachplanId)).all().map((e) => e.id);
    revalidate(v.fachplanId, einheiten);
    return { ok: true };
  });
}

const GrundrissSchema = z.object({
  fachplanId: z.string().min(1),
  umriss: z.enum(UMRISSE),
  kaesten: z.array(z.object({
    id: z.string().min(1),
    x: z.number().int(),
    y: z.number().int(),
    breite: z.number().int(),
    hoehe: z.number().int(),
  })).max(500),
});

/**
 * IDA-484 — DIE LAGEKARTE EINES PLANS, frei gezogen (Ruben 27.12.2026, Entwurf A): der Umriss und je
 * Fach sein Kasten. Ein Fach, das fehlt, behält seinen Kasten; ein fremdes Fach ist ein Fehler.
 * Jeder Kasten wird auf das Raster geklemmt (`kastenKlemmen`). Seite, Reihenfolge und Schritt bleiben.
 */
export async function grundrissSpeichern(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = GrundrissSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const plan = db.select({ id: fachplaene.id }).from(fachplaene).where(eq(fachplaene.id, v.fachplanId)).get();
    if (!plan) return festerFehler("Diesen Fachplan gibt es nicht mehr. Lade die Seite neu.");
    const vorhanden = new Set(db.select({ id: faecher.id }).from(faecher).where(eq(faecher.fachplanId, v.fachplanId)).all().map((f) => f.id));
    if (v.kaesten.some((k) => !vorhanden.has(k.id))) return festerFehler(REIHENFOLGE_VERALTET);
    try {
      db.transaction((tx) => {
        tx.update(fachplaene).set({ umriss: v.umriss }).where(eq(fachplaene.id, v.fachplanId)).run();
        for (const { id, ...k } of v.kaesten) {
          tx.update(faecher).set(kastenKlemmen(k)).where(eq(faecher.id, id)).run();
        }
      });
    } catch {
      return festerFehler("Die Lagekarte konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }
    const einheiten = db.select({ id: lagerorte.id }).from(lagerorte)
      .where(eq(lagerorte.fachplanId, v.fachplanId)).all().map((e) => e.id);
    revalidate(v.fachplanId, einheiten);
    return { ok: true };
  });
}

export async function fachLoeschen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = IdSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const fach = db.select({ fachplanId: faecher.fachplanId }).from(faecher).where(eq(faecher.id, geparst.data.id)).get();
    if (!fach) return festerFehler("Dieses Fach gibt es nicht mehr. Lade die Seite neu.");
    db.delete(faecher).where(eq(faecher.id, geparst.data.id)).run();
    revalidate(fach.fachplanId);
    return { ok: true };
  });
}

const ZuweisenSchema = z.object({
  einheitId: z.string().min(1),
  /** `null` nimmt den Plan weg. */
  fachplanId: z.string().min(1).nullable(),
});

/** Weist einer Einheit (Fahrzeug oder Tasche) einen Fachplan zu oder nimmt ihn weg. */
export async function fachplanZuweisen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = ZuweisenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const { einheitId, fachplanId } = geparst.data;
    const einheit = db.select({ typ: lagerorte.typ }).from(lagerorte).where(eq(lagerorte.id, einheitId)).get();
    if (!einheit || einheit.typ !== "fahrzeug") return festerFehler("Diese Einheit gibt es nicht mehr. Lade die Seite neu.");
    if (fachplanId) {
      const plan = db.select({ id: fachplaene.id, einheitId: fachplaene.einheitId }).from(fachplaene)
        .where(eq(fachplaene.id, fachplanId)).get();
      if (!plan) return festerFehler("Diesen Fachplan gibt es nicht mehr. Lade die Seite neu.");
      if (plan.einheitId !== null && plan.einheitId !== einheitId) {
        return festerFehler("Dieser Fachplan gehört zu einer anderen Einheit.");
      }
    }
    db.update(lagerorte).set({ fachplanId }).where(eq(lagerorte.id, einheitId)).run();
    revalidate(fachplanId ?? undefined, [einheitId]);
    return { ok: true };
  });
}

const EigenerPlanSchema = z.object({
  einheitId: z.string().min(1),
  art: z.enum(VORSCHLAG_ARTEN),
});

/**
 * IDA-484 — DER EIGENE PLAN EINER EINHEIT, angelegt aus einem Vorschlag (Kopie des gemeinsamen
 * Plans, aus den Fächern der Einheit, oder leer) und gleich zugewiesen. Danach ist er ein
 * gewöhnlicher Plan: Fächer, Lage und Reihenfolge im Check ändert der Editor.
 *
 * ⚠️ Der Vorschlag wird HIER neu gerechnet; der Client nennt nur die Art (`domain/eigenerPlan.ts`).
 */
export async function eigenenFachplanAnlegen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis<{ id: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    const geparst = EigenerPlanSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const { einheitId, art } = geparst.data;
    const einheit = db.select({ name: lagerorte.name, typ: lagerorte.typ }).from(lagerorte)
      .where(eq(lagerorte.id, einheitId)).get();
    if (!einheit || einheit.typ !== "fahrzeug") return festerFehler("Diese Einheit gibt es nicht mehr. Lade die Seite neu.");
    const vorschlaege = eigenerPlanVorschlaegeFuerEinheit(db, einheitId, stammTypen());
    if (!vorschlaege) return festerFehler("Diese Einheit hat schon einen eigenen Fachplan.");
    const vorschlag = vorschlaege.find((v) => v.art === art);
    if (!vorschlag) return festerFehler("Diesen Vorschlag gibt es für diese Einheit nicht.");
    const vergeben = new Set(db.select({ name: fachplaene.name }).from(fachplaene).all().map((p) => fachSchluessel(p.name)));
    const id = newId();
    try {
      db.transaction((tx) => {
        tx.insert(fachplaene).values({
          id, name: eigenerPlanName(einheit.name, vergeben), createdAt: new Date(), einheitId, umriss: vorschlag.umriss ?? "lang",
        }).run();
        for (const { kasten, ...f } of vorschlag.faecher) {
          tx.insert(faecher).values({ id: newId(), fachplanId: id, ...f, ...(kasten ?? {}) }).run();
        }
        tx.update(lagerorte).set({ fachplanId: id }).where(eq(lagerorte.id, einheitId)).run();
      });
    } catch (e) {
      if (istEindeutigkeit(e)) return festerFehler("Diese Einheit hat schon einen eigenen Fachplan.");
      return festerFehler("Der Fachplan konnte nicht angelegt werden. Versuch es bitte noch einmal.");
    }
    revalidate(id, [einheitId]);
    return { ok: true, wert: { id } };
  });
}
