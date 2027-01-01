"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { checks, newId, plomben } from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { parseCheckErgebnis } from "../_lib/checkErgebnis";
import type { Leser } from "../_lib/lesepfade/bestand";
import type { Loeschbarkeit } from "../_lib/loeschen";
import { findeFahrzeug } from "../_lib/schreibpfade/fahrzeug";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { pruefSatz, SEITE_VERALTET } from "@/core/formular/fehler";

/**
 * Plomben einer Einheit pflegen (IDA-222).
 *
 * Die Verwaltung legt fest, WELCHE Behaelter verplombt werden und in welchem
 * Fach der Soll-Bestueckung sie liegen. Die NUMMER setzt sie hier nicht — die
 * setzt der Check, wenn der Behaelter wirklich zu ist. Eine Nummer aus der
 * Verwaltung bezeugte einen Verschluss, den niemand gesehen hat.
 *
 * IDA-457: EIN ANDERES FACH LAESST DIE PLOMBE STEHEN. Das Fach sagt nur, wo sie
 * sitzt; abgedeckt wird nichts (`_lib/plombe.ts`). Bis dahin oeffnete der
 * Fachwechsel sie. ⚠️ Das REAKTIVIEREN oeffnet sie weiter: was stillgelegt war,
 * kann zwischendurch geoeffnet worden sein.
 */

const FEHLER = "Die Plombe konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

function validierungsFehler(e: unknown): Extract<ActionErgebnis, { ok: false }> {
  const feldFehler = zodFehler(e);
  return {
    ok: false,
    fehler: feldFehler ? pruefSatz(feldFehler) : FEHLER,
    ...(feldFehler ? { feldFehler } : {}),
  };
}

const fach = z.string().trim().max(120, "Das Fach darf höchstens 120 Zeichen lang sein.").nullable()
  .transform((v) => (v ? v : null));

const AnlegenSchema = z.object({
  lagerortId: z.string().min(1),
  bezeichnung: z.string().trim().min(1, "Die Bezeichnung des Behälters fehlt.").max(120, "Die Bezeichnung des Behälters darf höchstens 120 Zeichen lang sein."),
  fachLabel: fach,
});

export async function plombeAnlegen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {
    let v: z.output<typeof AnlegenSchema>;
    try {
      v = AnlegenSchema.parse(eingabe);
    } catch (e) {
      return validierungsFehler(e);
    }
    if (!findeFahrzeug(db, v.lagerortId)) return { ok: false, fehler: "Diese Einheit gibt es nicht mehr. Lade die Seite neu." };

    const id = newId();
    try {
      const sortierung = db.select().from(plomben).where(eq(plomben.lagerortId, v.lagerortId)).all().length;
      db.insert(plomben).values({
        id, lagerortId: v.lagerortId, bezeichnung: v.bezeichnung, fachLabel: v.fachLabel,
        sortierung, createdAt: new Date(),
      }).run();
    } catch {
      return { ok: false, fehler: FEHLER };
    }
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.lagerortId));
    return { ok: true, wert: { id } };
  });
}

const AendernSchema = z.object({
  id: z.string().min(1),
  lagerortId: z.string().min(1),
  bezeichnung: z.string().trim().min(1, "Die Bezeichnung des Behälters fehlt.").max(120, "Die Bezeichnung des Behälters darf höchstens 120 Zeichen lang sein.").optional(),
  fachLabel: fach.optional(),
  aktiv: z.boolean().optional(),
});

export async function plombeAendern(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {
    let v: z.output<typeof AendernSchema>;
    try {
      v = AendernSchema.parse(eingabe);
    } catch (e) {
      return validierungsFehler(e);
    }
    const wo = and(eq(plomben.id, v.id), eq(plomben.lagerortId, v.lagerortId));
    try {
      const alt = db.select().from(plomben).where(wo).get();
      if (!alt) return { ok: false, fehler: "Diese Plombe gibt es nicht mehr. Lade die Seite neu." };
      const reaktiviert = v.aktiv === true && !alt.aktiv;
      db.update(plomben).set({
        ...(v.bezeichnung !== undefined ? { bezeichnung: v.bezeichnung } : {}),
        ...(v.fachLabel !== undefined ? { fachLabel: v.fachLabel } : {}),
        ...(v.aktiv !== undefined ? { aktiv: v.aktiv } : {}),
        // Kopf: eine Rueckkehr aus der Stilllegung oeffnet die Plombe.
        ...(reaktiviert ? { nummer: null, gesetztAt: null } : {}),
      }).where(wo).run();
    } catch {
      return { ok: false, fehler: FEHLER };
    }
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.lagerortId));
    return { ok: true };
  });
}

/*
 * IDA-429 — LOESCHEN, SOLANGE KEIN CHECK DIE PLOMBE KENNT.
 *
 * Der Nachweis einer Plombe ist der Check, der sie abgelesen oder gesetzt hat
 * (`checks.ergebnis`, Liste `plomben`). Haengt keiner daran, ist sie reine
 * Stammdatenzeile — ein Tippfehler beim Anlegen — und darf weg. Sonst bleibt
 * nur Stilllegen: der Check nennt sie zwar mit ihrem Namen von damals, aber
 * die Verlaufsansichten loesen `plombeId` weiterhin auf.
 *
 * ⚠️ EIGENE ACTIONS UND KEINE `ElementArt`: die generische Loesch-Action kennt
 * je Art feste Revalidierungspfade, eine Plombe lebt aber auf dem Blatt IHRER
 * Einheit. Derselbe Sonderweg wie bei den Vorlagen (`_lib/loeschen.ts`).
 */

const LoeschenSchema = z.object({
  id: z.string().min(1),
  lagerortId: z.string().min(1),
});

/** Wie viele Checks dieser Einheit die Plombe abgelesen oder gesetzt haben. */
function checksMitPlombe(db: Leser, lagerortId: string, plombeId: string): number {
  return db.select({ ergebnis: checks.ergebnis }).from(checks)
    .where(eq(checks.fahrzeugId, lagerortId))
    .all()
    .filter(({ ergebnis }) => {
      const e = parseCheckErgebnis(ergebnis);
      return e.version === 2 && (e.plomben ?? []).some((p) => p.plombeId === plombeId);
    }).length;
}

function pruefePlombe(db: Leser, v: z.output<typeof LoeschenSchema>): Loeschbarkeit {
  const da = db.select({ id: plomben.id }).from(plomben)
    .where(and(eq(plomben.id, v.id), eq(plomben.lagerortId, v.lagerortId))).get();
  if (!da) {
    return {
      loeschbar: false,
      grund: "Diese Plombe gibt es nicht mehr — die Liste ist vermutlich veraltet.",
      kannDeaktivieren: false,
    };
  }
  const n = checksMitPlombe(db, v.lagerortId, v.id);
  if (n === 0) return { loeschbar: true };
  return {
    loeschbar: false,
    grund: `Noch mit ${n} ${n === 1 ? "Check" : "Checks"} verknüpft — Löschen würde den Nachweis zerstören.`,
    kannDeaktivieren: true,
  };
}

export async function pruefePlombeLoeschbar(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<Loeschbarkeit>> {
  await requireLagerbuchAdmin();
  let v: z.output<typeof LoeschenSchema>;
  try {
    v = LoeschenSchema.parse(eingabe);
  } catch {
    return { ok: false, fehler: SEITE_VERALTET };
  }
  const status = pruefePlombe(db, v);
  // Zwei Zweige, weil `ActionErgebnis` ueber die Vereinigung verteilt (wie in `loeschen.ts`).
  if (status.loeschbar) return { ok: true, wert: status };
  return { ok: true, wert: status };
}

export async function plombeLoeschen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {
    let v: z.output<typeof LoeschenSchema>;
    try {
      v = LoeschenSchema.parse(eingabe);
    } catch {
      return { ok: false, fehler: SEITE_VERALTET };
    }
    let status: Loeschbarkeit;
    try {
      // Pruefen und Loeschen in EINER Transaktion: ein Check, der dazwischen
      // abschliesst, darf die Plombe nicht unter sich verlieren.
      status = db.transaction((tx) => {
        const aktuell = pruefePlombe(tx, v);
        if (aktuell.loeschbar) {
          tx.delete(plomben)
            .where(and(eq(plomben.id, v.id), eq(plomben.lagerortId, v.lagerortId)))
            .run();
        }
        return aktuell;
      });
    } catch {
      return { ok: false, fehler: "Die Plombe konnte nicht gelöscht werden. Versuch es bitte noch einmal." };
    }
    if (!status.loeschbar) return { ok: false, fehler: status.grund };
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.lagerortId));
    return { ok: true };
  });
}
