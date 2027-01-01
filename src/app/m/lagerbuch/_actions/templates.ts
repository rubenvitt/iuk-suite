"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq, isNotNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import {
  fahrzeugTemplates,
  lagerorte,
  newId,
  sollPositionen,
  templatePositionen,
} from "../_db/schema";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { sollMaxNorm } from "../_lib/domain/sollBereich";
import { naechsteSortierung, REIHENFOLGE_VERALTET, vollstaendigeReihenfolge } from "../_lib/reihenfolge";
import { findeFahrzeug } from "../_lib/schreibpfade/fahrzeug";
import {
  syncFahrzeugTemplate,
  type SyncErgebnis,
} from "../_lib/schreibpfade/templateSync";
import { bereinigeVerfallOhneAktivesSoll } from "../_lib/schreibpfade/lagerortVerfall";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { pruefSatz } from "@/core/formular/fehler";

const VERFALL_PFAD = "/m/lagerbuch/verwaltung/verfall";

/** Eine geordnete Pfadliste fuer alle elf Actions. */
function revalidate(fahrzeugId?: string) {
  revalidatePath("/m/lagerbuch/verwaltung/vorlagen");
  revalidatePath("/m/lagerbuch/verwaltung/fahrzeuge");
  if (fahrzeugId) {
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", fahrzeugId));
  }
}

type FehlerErgebnis = Extract<ActionErgebnis, { ok: false }>;

function validierungsFehler(e: unknown): FehlerErgebnis {
  const feldFehler = zodFehler(e);
  return {
    ok: false,
    fehler: pruefSatz(feldFehler),
    ...(feldFehler ? { feldFehler } : {}),
  };
}

function festerFehler(fehler: string): FehlerErgebnis {
  return { ok: false, fehler };
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * Bleibt modul-intern: Eine Transaktion ist kein serialisierbarer
 * Server-Action-Parameter. Grabsteine verlieren ohne Vorlagenverknuepfung ihre
 * Bedeutung; alle uebrigen materialisierten Zeilen behalten ihre Identitaet.
 */
function loeseFahrzeugVonTemplate(tx: Tx, fahrzeugId: string) {
  tx.delete(sollPositionen)
    .where(and(
      eq(sollPositionen.fahrzeugId, fahrzeugId),
      eq(sollPositionen.entfernt, true),
    ))
    .run();
  tx.update(sollPositionen)
    .set({ templatePositionId: null, ueberschrieben: false })
    .where(and(
      eq(sollPositionen.fahrzeugId, fahrzeugId),
      isNotNull(sollPositionen.templatePositionId),
    ))
    .run();
  tx.update(lagerorte)
    .set({ templateId: null })
    .where(eq(lagerorte.id, fahrzeugId))
    .run();
}

const TemplateSchema = z.object({
  name: z.string().trim().min(1, "Der Name fehlt."),
});

export async function createTemplate(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = TemplateSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);

    const id = newId();
    try {
      db.insert(fahrzeugTemplates).values({
        id,
        name: geparst.data.name,
        aktiv: true,
        createdAt: new Date(),
      }).run();
    } catch {
      return festerFehler("Die Vorlage konnte nicht angelegt werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    return { ok: true, wert: { id } };
  });
}

const RenameSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Der Name fehlt."),
});

export async function renameTemplate(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = RenameSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);

    try {
      db.update(fahrzeugTemplates)
        .set({ name: geparst.data.name })
        .where(eq(fahrzeugTemplates.id, geparst.data.id))
        .run();
    } catch {
      return festerFehler("Die Vorlage konnte nicht umbenannt werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    return { ok: true };
  });
}

const TemplateAktivSchema = z.object({
  id: z.string().min(1),
  aktiv: z.boolean(),
});

export async function setTemplateAktiv(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = TemplateAktivSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);

    try {
      db.update(fahrzeugTemplates)
        .set({ aktiv: geparst.data.aktiv })
        .where(eq(fahrzeugTemplates.id, geparst.data.id))
        .run();
    } catch {
      return festerFehler("Der Status der Vorlage konnte nicht geändert werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    return { ok: true };
  });
}

const DeleteTemplateSchema = z.object({ id: z.string().min(1) });

export async function deleteTemplate(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = DeleteTemplateSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);

    try {
      db.transaction((tx) => {
        const fahrzeuge = tx.select().from(lagerorte)
          .where(and(
            eq(lagerorte.templateId, geparst.data.id),
            eq(lagerorte.typ, "fahrzeug"),
          )).all();
        for (const fahrzeug of fahrzeuge) {
          loeseFahrzeugVonTemplate(tx, fahrzeug.id);
        }
        tx.delete(templatePositionen)
          .where(eq(templatePositionen.templateId, geparst.data.id)).run();
        tx.delete(fahrzeugTemplates)
          .where(eq(fahrzeugTemplates.id, geparst.data.id)).run();
      });
    } catch {
      return festerFehler("Die Vorlage konnte nicht gelöscht werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    return { ok: true };
  });
}

const TemplatePosSchema = z.object({
  id: z.string().min(1).optional(),
  templateId: z.string().min(1),
  fachLabel: z.string().trim().min(1, "Das Fach fehlt."),
  artikelId: z.string().min(1, "Wähl einen Artikel."),
  soll: z.coerce.number().int("Das Soll muss eine ganze Zahl sein.").positive("Das Soll muss mindestens 1 sein."),
  /** IDA-476: fehlt sie bei einer neuen Position, kommt die Position ans Ende ihres Fachs. */
  sort: z.coerce.number().int().optional(),
  /** IDA-223. Fehlt er, bleibt der gespeicherte Wert — das Soll-Feld sendet ihn nicht. */
  immerZaehlen: z.boolean().optional(),
  /** IDA-247: „OK bis" — dieselbe Regel wie in `sollPositionSetzen`. */
  sollMax: z.number().int("„OK bis“ muss eine ganze Zahl sein.").positive("„OK bis“ muss mindestens 1 sein.").max(9999, "„OK bis“ darf höchstens 9999 sein.").nullable().optional(),
});

export async function templatePositionSetzen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = TemplatePosSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const id = v.id ?? newId();
    const felder = {
      templateId: v.templateId,
      fachLabel: v.fachLabel,
      artikelId: v.artikelId,
      soll: v.soll,
      ...(v.sort === undefined ? {} : { sort: v.sort }),
      ...(v.immerZaehlen === undefined ? {} : { immerZaehlen: v.immerZaehlen }),
    };

    try {
      if (v.id) {
        const gespeichert = v.sollMax === undefined
          ? db.select({ sollMax: templatePositionen.sollMax }).from(templatePositionen)
              .where(eq(templatePositionen.id, v.id)).get()?.sollMax
          : v.sollMax;
        db.update(templatePositionen)
          .set({ ...felder, sollMax: sollMaxNorm(v.soll, gespeichert) })
          .where(eq(templatePositionen.id, v.id))
          .run();
      } else {
        const sort = v.sort ?? naechsteSortierung(
          db.select({ sort: templatePositionen.sort, fachLabel: templatePositionen.fachLabel })
            .from(templatePositionen).where(eq(templatePositionen.templateId, v.templateId)).all()
            .filter((z) => z.fachLabel === v.fachLabel).map((z) => z.sort),
        );
        db.insert(templatePositionen)
          .values({ id, ...felder, sort, sollMax: sollMaxNorm(v.soll, v.sollMax) }).run();
      }
    } catch {
      return festerFehler("Die Vorlagenposition konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    return { ok: true, wert: { id } };
  });
}

const OrdnenSchema = z.object({
  templateId: z.string().min(1),
  fachLabel: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1).max(500),
});

/**
 * IDA-476 — DIE REIHENFOLGE IM FACH EINER VORLAGE. `ids` ist das ganze Fach in der neuen Folge.
 *
 * Die Einheiten der Vorlage bekommen die Folge SOFORT, nicht erst beim nächsten Übernehmen: die
 * Reihenfolge ist keine Mengenänderung, über die jemand am Fahrzeug entscheiden müsste. Auch eine
 * dort überschriebene Zeile folgt ihr — `ueberschrieben` schützt Soll und „OK bis", nicht den Platz
 * im Fach.
 */
export async function templatePositionenOrdnen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = OrdnenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;

    try {
      const imFach = db.select({ id: templatePositionen.id, fachLabel: templatePositionen.fachLabel })
        .from(templatePositionen).where(eq(templatePositionen.templateId, v.templateId)).all()
        .filter((z) => z.fachLabel === v.fachLabel).map((z) => z.id);
      if (!vollstaendigeReihenfolge(imFach, v.ids)) return festerFehler(REIHENFOLGE_VERALTET);

      db.transaction((tx) => {
        v.ids.forEach((id, i) => {
          tx.update(templatePositionen).set({ sort: i + 1 }).where(eq(templatePositionen.id, id)).run();
          tx.update(sollPositionen).set({ sort: i + 1 })
            .where(eq(sollPositionen.templatePositionId, id)).run();
        });
      });
    } catch {
      return festerFehler("Die Reihenfolge konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    for (const f of db.select({ id: lagerorte.id }).from(lagerorte)
      .where(eq(lagerorte.templateId, v.templateId)).all()) {
      revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", f.id));
    }
    return { ok: true };
  });
}

const TemplatePosEntfernenSchema = z.object({ id: z.string().min(1) });

export async function templatePositionEntfernen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = TemplatePosEntfernenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);

    try {
      db.transaction((tx) => {
        const referenzierend = tx.select().from(sollPositionen)
          .where(eq(sollPositionen.templatePositionId, geparst.data.id)).all();
        for (const row of referenzierend) {
          if (row.ueberschrieben) {
            tx.update(sollPositionen)
              .set({ templatePositionId: null, ueberschrieben: false })
              .where(eq(sollPositionen.id, row.id))
              .run();
          } else {
            tx.delete(sollPositionen).where(eq(sollPositionen.id, row.id)).run();
          }
          bereinigeVerfallOhneAktivesSoll(tx, row.fahrzeugId, row.artikelId);
        }
        tx.delete(templatePositionen)
          .where(eq(templatePositionen.id, geparst.data.id)).run();
      });
    } catch {
      return festerFehler("Die Vorlagenposition konnte nicht entfernt werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    revalidatePath(VERFALL_PFAD);
    return { ok: true };
  });
}

/*
 * ⚠️ NEUTRAL, WEIL DIE ART HIER NICHT ZU WISSEN IST (DRK-309, Reviewrunde 12).
 * Die Regel dieses PRs lautet: wo die Art bekannt ist, steht sie auch da. Sie
 * steht in der Zeile — und dieser Satz faellt genau dann, wenn es die Zeile
 * nicht (mehr) gibt. Eine Tasche ist im Modell dasselbe Objekt wie ein
 * Fahrzeug, alle Wege hier nehmen also beide; „Fahrzeug nicht gefunden" waere
 * eine Aussage ueber etwas, das die Abfrage gerade NICHT gefunden hat, und
 * schickte die Suche auf die falsche Liste.
 */
const EINHEIT_FEHLT = "Diese Einheit gibt es nicht mehr. Lade die Seite neu.";

const ZuweisenSchema = z.object({
  fahrzeugId: z.string().min(1),
  templateId: z.string().min(1),
});

export async function fahrzeugTemplateZuweisen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<SyncErgebnis>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<SyncErgebnis>> => {

    const geparst = ZuweisenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    if (!findeFahrzeug(db, geparst.data.fahrzeugId)) {
      return festerFehler(EINHEIT_FEHLT);
    }

    let ergebnis: SyncErgebnis;
    try {
      ergebnis = db.transaction((tx) => {
        tx.update(lagerorte)
          .set({ templateId: geparst.data.templateId })
          .where(and(
            eq(lagerorte.id, geparst.data.fahrzeugId),
            eq(lagerorte.typ, "fahrzeug"),
          ))
          .run();
        return syncFahrzeugTemplate(tx, geparst.data.fahrzeugId);
      });
    } catch {
      return festerFehler("Vorlage konnte dem Fahrzeug nicht zugewiesen werden.");
    }

    revalidate(geparst.data.fahrzeugId);
    revalidatePath(VERFALL_PFAD);
    return { ok: true, wert: ergebnis };
  });
}

const SyncSchema = z.object({ fahrzeugId: z.string().min(1) });

export async function fahrzeugTemplateSync(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<SyncErgebnis>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<SyncErgebnis>> => {

    const geparst = SyncSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    if (!findeFahrzeug(db, geparst.data.fahrzeugId)) {
      return festerFehler(EINHEIT_FEHLT);
    }

    let ergebnis: SyncErgebnis;
    try {
      ergebnis = db.transaction((tx) =>
        syncFahrzeugTemplate(tx, geparst.data.fahrzeugId));
    } catch {
      return festerFehler("Die Vorlage konnte nicht auf die Einheiten übertragen werden. Versuch es bitte noch einmal.");
    }

    revalidate(geparst.data.fahrzeugId);
    revalidatePath(VERFALL_PFAD);
    return { ok: true, wert: ergebnis };
  });
}

const SyncAlleSchema = z.object({ templateId: z.string().min(1) });

export async function templateAufFahrzeugeSyncen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<SyncErgebnis & { fahrzeuge: number }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<SyncErgebnis & { fahrzeuge: number }>> => {

    const geparst = SyncAlleSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);

    let ergebnis: SyncErgebnis & { fahrzeuge: number };
    try {
      ergebnis = db.transaction((tx) => {
        const fahrzeuge = tx.select().from(lagerorte)
          .where(and(
            eq(lagerorte.templateId, geparst.data.templateId),
            eq(lagerorte.typ, "fahrzeug"),
          )).all();
        const summe: SyncErgebnis = {
          hinzugefuegt: 0,
          aktualisiert: 0,
          uebersprungen: 0,
          entfernt: 0,
          losgeloest: 0,
        };
        for (const fahrzeug of fahrzeuge) {
          const sync = syncFahrzeugTemplate(tx, fahrzeug.id);
          summe.hinzugefuegt += sync.hinzugefuegt;
          summe.aktualisiert += sync.aktualisiert;
          summe.uebersprungen += sync.uebersprungen;
          summe.entfernt += sync.entfernt;
          summe.losgeloest += sync.losgeloest;
        }
        return { fahrzeuge: fahrzeuge.length, ...summe };
      });
    } catch {
      return festerFehler("Die Vorlage konnte nicht auf die Einheiten übertragen werden. Versuch es bitte noch einmal.");
    }

    revalidate();
    revalidatePath(VERFALL_PFAD);
    return { ok: true, wert: ergebnis };
  });
}

const LoesenSchema = z.object({ fahrzeugId: z.string().min(1) });

export async function fahrzeugTemplateLoesen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = LoesenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    if (!findeFahrzeug(db, geparst.data.fahrzeugId)) {
      return festerFehler(EINHEIT_FEHLT);
    }

    try {
      db.transaction((tx) =>
        loeseFahrzeugVonTemplate(tx, geparst.data.fahrzeugId));
    } catch {
      return festerFehler("Die Verknüpfung mit der Vorlage konnte nicht gelöst werden. Versuch es bitte noch einmal.");
    }

    revalidate(geparst.data.fahrzeugId);
    return { ok: true };
  });
}

const AusFahrzeugSchema = z.object({
  fahrzeugId: z.string().min(1),
  name: z.string().trim().min(1, "Der Name fehlt."),
  verknuepfen: z.boolean().default(true),
});

export async function templateAusFahrzeug(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = AusFahrzeugSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    if (!findeFahrzeug(db, v.fahrzeugId)) {
      return festerFehler(EINHEIT_FEHLT);
    }
    const templateId = newId();

    try {
      db.transaction((tx) => {
        tx.insert(fahrzeugTemplates).values({
          id: templateId,
          name: v.name,
          aktiv: true,
          createdAt: new Date(),
        }).run();
        const rows = tx.select().from(sollPositionen)
          .where(eq(sollPositionen.fahrzeugId, v.fahrzeugId)).all()
          .filter((row) => !row.entfernt);

        for (const row of rows) {
          const templatePositionId = newId();
          tx.insert(templatePositionen).values({
            id: templatePositionId,
            templateId,
            fachLabel: row.fachLabel,
            sort: row.sort,
            artikelId: row.artikelId,
            soll: row.soll,
            immerZaehlen: row.immerZaehlen,
            sollMax: row.sollMax,
          }).run();
          if (v.verknuepfen) {
            tx.update(sollPositionen)
              .set({ templatePositionId, ueberschrieben: false })
              .where(eq(sollPositionen.id, row.id))
              .run();
          }
        }

        if (v.verknuepfen) {
          tx.update(lagerorte)
            .set({ templateId })
            .where(eq(lagerorte.id, v.fahrzeugId))
            .run();
        }
      });
    } catch {
      return festerFehler("Die Vorlage konnte nicht aus dem Fahrzeug erstellt werden. Versuch es bitte noch einmal.");
    }

    revalidate(v.fahrzeugId);
    return { ok: true, wert: { id: templateId } };
  });
}
