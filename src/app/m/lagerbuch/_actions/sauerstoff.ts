"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { lagerorte, newId, o2Flaschen, o2Messungen } from "../_db/schema";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import {
  O2_WECHSEL_MAX_PROZENT,
  O2_WECHSEL_MIN_PROZENT,
  O2_WECHSEL_VORGABE_PROZENT,
} from "../_lib/domain/o2";
import { istEntnahmebox, MONAT_REGEX } from "../_lib/konstanten";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { lagerbuchAbgleichen } from "@/app/m/wartung/_lib/lagerbuchLauf";
import { pruefFehler, pruefSatz, SEITE_VERALTET } from "@/core/formular/fehler";

const LISTENPFAD = "/m/lagerbuch/verwaltung/sauerstoff";
const LAGERORT_FEHLER = "Diesen Standort gibt es nicht mehr, oder er ist stillgelegt. Wähl einen anderen.";
const FLASCHE_FEHLER = "Diese Sauerstoffflasche gibt es nicht mehr. Lade die Seite neu.";

function fehlerhaft(fehler: unknown): ActionErgebnis<never> {
  const feldFehler = zodFehler(fehler);
  return {
    ok: false,
    fehler: pruefSatz(feldFehler),
    ...(feldFehler ? { feldFehler } : {}),
  };
}

/**
 * ⚠️ DIE ENTNAHMEBOX FÄLLT HIER MIT DURCH (DRK-314, Codex-Review zu PR #175).
 * Sie ist ein AKTIVER Lagerort und käme durch die `aktiv`-Probe klaglos durch —
 * die Auswahl im Formular bietet sie zwar nicht an, aber eine Server Action ist
 * ein EIGENER Einstiegspunkt, und eine selbst gebaute Anfrage erreicht sie
 * unabhängig davon, welche Seite sie eingebaut hat. Der Fehlgriff wäre STILL:
 * die Flasche stünde dauerhaft an einem Ort, den kein Check besucht, und
 * verschwände damit aus dem Fahrzeugcheck, ohne dass irgendwo etwas rot wird.
 *
 * ⚠️ IM PRÄDIKAT UND NICHT AN DER AUFRUFSTELLE, anders als in `geraete.ts` und
 * `bz.ts`: hier GIBT es ein Prädikat, und damit bekommt jeder künftige Aufrufer
 * die Bedingung mit — statt nur der, den man gerade ansieht.
 */
function istAktiverLagerort(db: DB, id: string): boolean {
  if (istEntnahmebox(id)) return false;
  return Boolean(db.select({ id: lagerorte.id })
    .from(lagerorte)
    .where(and(eq(lagerorte.id, id), eq(lagerorte.aktiv, true)))
    .get());
}

function flascheExistiert(db: DB, id: string): boolean {
  return Boolean(db.select({ id: o2Flaschen.id })
    .from(o2Flaschen)
    .where(eq(o2Flaschen.id, id))
    .get());
}

const FlascheSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, "Der Name fehlt."),
  lagerortId: z.string().min(1, "Wähl einen Standort."),
  groesseLiter: z.coerce.number().int("Die Größe muss eine ganze Zahl sein.").positive("Die Größe muss mindestens 1 Liter sein.").optional(),
  // Der Vorgabewert wird bei jedem Schreiben materialisiert. Ein Rückfall im
  // Lesepfad würde eine fehlkonfigurierte Flasche fachlich falsch bewerten.
  nennfuelldruckBar: z.coerce.number()
    .int("Der Nennfülldruck muss eine ganze Zahl sein.")
    .positive("Der Nennfülldruck muss größer als 0 sein.")
    .default(200),
  // DRK-308 — die Einheit ist PROZENT vom Nennfülldruck, nicht bar. Dieselbe
  // Begründung wie im Schema: „25 % / 50 bar" ist ein Grenzwert in zwei
  // Einheiten, und beide fallen nur bei Nennfülldruck 200 zusammen.
  //
  // ⚠️ Der Bereich ist 1..99 und nicht 0..100. Bei 0 warnt die Ampel nie, bei
  // 100 immer — beides ist kein eingestellter Grenzwert, sondern ein
  // ausgeschalteter, und ein ausgeschalteter Wechselhinweis gehört nicht in ein
  // Zahlenfeld, in dem er wie eine Einstellung aussieht.
  wechselAbProzent: z.coerce.number()
    .int("Der Wechselhinweis muss eine ganze Zahl sein.")
    .min(O2_WECHSEL_MIN_PROZENT, `Der Wechselhinweis muss mindestens bei ${O2_WECHSEL_MIN_PROZENT} % liegen.`)
    .max(O2_WECHSEL_MAX_PROZENT, `Der Wechselhinweis darf höchstens bei ${O2_WECHSEL_MAX_PROZENT} % liegen.`)
    .default(O2_WECHSEL_VORGABE_PROZENT),
  /** IDA-441: das Fach auf der Einheit. Regel wie `fachLabel` in `geraete.ts`. */
  fachLabel: z.string().trim().max(80, "Das Fach darf höchstens 80 Zeichen lang sein.").optional(),
  /**
   * IDA-448: der Verfall der Flasche am Platz („YYYY-MM“, vom Etikett). Fehlt = unverändert,
   * `""`/`null` = gelöscht. Im Alltag trägt ihn der Check ein; hier korrigiert die Verwaltung.
   */
  verfall: z.union([z.string().regex(MONAT_REGEX, "Der Verfall muss ein Monat sein, zum Beispiel 03/2027."), z.literal("")])
    .nullable().optional(),
});

const FACH_FEHLER = "Gib das Fach an, in dem die Flasche auf der Einheit liegt.";

export async function flascheSpeichern(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = FlascheSchema.safeParse(eingabe);
    if (!geparst.success) return fehlerhaft(geparst.error);
    const v = geparst.data;

    if (!istAktiverLagerort(db, v.lagerortId)) {
      return pruefFehler({ lagerortId: LAGERORT_FEHLER });
    }

    // IDA-441 — das Fach: Pflicht auf einer Einheit, im Handlager keins.
    const aufEinheit = db.select({ typ: lagerorte.typ }).from(lagerorte)
      .where(eq(lagerorte.id, v.lagerortId)).get()?.typ === "fahrzeug";
    const fachGeschickt = v.fachLabel !== undefined;
    if (aufEinheit && (!v.id || fachGeschickt) && !v.fachLabel) {
      return pruefFehler({ fachLabel: FACH_FEHLER });
    }
    const fach = !aufEinheit
      ? { fachLabel: null }
      : fachGeschickt ? { fachLabel: v.fachLabel || null } : {};

    const id = v.id ?? newId();
    if (v.id) {
      if (!flascheExistiert(db, v.id)) {
        return { ok: false, fehler: FLASCHE_FEHLER };
      }
      db.update(o2Flaschen)
        .set({
          name: v.name,
          lagerortId: v.lagerortId,
          groesseLiter: v.groesseLiter ?? null,
          nennfuelldruckBar: v.nennfuelldruckBar,
          wechselAbProzent: v.wechselAbProzent,
          ...fach,
          ...(v.verfall !== undefined ? { verfall: v.verfall || null } : {}),
        })
        .where(eq(o2Flaschen.id, v.id))
        .run();
      revalidatePath(verwaltungDetailPfadIntern("sauerstoff", v.id));
    } else {
      db.insert(o2Flaschen).values({
        id,
        name: v.name,
        lagerortId: v.lagerortId,
        groesseLiter: v.groesseLiter ?? null,
        nennfuelldruckBar: v.nennfuelldruckBar,
        wechselAbProzent: v.wechselAbProzent,
        ...fach,
        verfall: v.verfall || null,
        aktiv: true,
        createdAt: new Date(),
      }).run();
    }

    lagerbuchAbgleichen(); // IDA-559: die Gerätewartung zieht Name, Ort, Fach und Ausmustern sofort nach; wirft nie.
    revalidatePath(LISTENPFAD);
    return { ok: true, wert: { id } };
  });
}

const AktivSchema = z.object({
  id: z.string().min(1),
  aktiv: z.boolean(),
});

export async function setFlascheAktiv(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = AktivSchema.safeParse(eingabe);
    if (!geparst.success) return { ok: false, fehler: SEITE_VERALTET };
    const v = geparst.data;

    if (!flascheExistiert(db, v.id)) {
      return { ok: false, fehler: FLASCHE_FEHLER };
    }
    db.update(o2Flaschen)
      .set({ aktiv: v.aktiv })
      .where(eq(o2Flaschen.id, v.id))
      .run();
    lagerbuchAbgleichen();
    revalidatePath(LISTENPFAD);
    revalidatePath(verwaltungDetailPfadIntern("sauerstoff", v.id));
    return { ok: true };
  });
}

const UmsetzenSchema = z.object({
  flascheId: z.string().min(1),
  lagerortId: z.string().min(1, "Wähl einen Standort."),
  /** IDA-441: das Fach am neuen Ort; ohne Angabe dort unbekannt (`null`, Warnung). */
  fachLabel: z.string().trim().max(80, "Das Fach darf höchstens 80 Zeichen lang sein.").optional(),
});

/**
 * Verwaltungscheck: eine Flasche an einen anderen Standort setzen, sonst
 * nichts. Zielregel wie `flascheSpeichern` (`istAktiverLagerort`, nie die
 * Entnahmebox); Größe, Nennfülldruck und Wechselgrenze bleiben.
 */
export async function flascheUmsetzen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = UmsetzenSchema.safeParse(eingabe);
    if (!geparst.success) return fehlerhaft(geparst.error);
    const { flascheId, lagerortId, fachLabel } = geparst.data;

    const flasche = db.select({ lagerortId: o2Flaschen.lagerortId, aktiv: o2Flaschen.aktiv, fachLabel: o2Flaschen.fachLabel })
      .from(o2Flaschen)
      .where(eq(o2Flaschen.id, flascheId))
      .get();
    if (!flasche || !flasche.aktiv) {
      return { ok: false, fehler: "Diese Sauerstoffflasche gibt es nicht mehr, oder sie ist deaktiviert. Lade die Seite neu." };
    }
    if (!istAktiverLagerort(db, lagerortId)) {
      return pruefFehler({ lagerortId: LAGERORT_FEHLER });
    }

    const typVon = (id: string) => db.select({ typ: lagerorte.typ }).from(lagerorte)
      .where(eq(lagerorte.id, id)).get()?.typ;
    const altTyp = typVon(flasche.lagerortId);
    const neuTyp = typVon(lagerortId);

    // IDA-441: ein anderer Ort hat andere Fächer — ohne Angabe ist das Fach dort unbekannt.
    const neuesFach = neuTyp !== "fahrzeug"
      ? null
      : fachLabel ? fachLabel : lagerortId === flasche.lagerortId ? flasche.fachLabel : null;
    db.update(o2Flaschen).set({ lagerortId, fachLabel: neuesFach }).where(eq(o2Flaschen.id, flascheId)).run();

    lagerbuchAbgleichen();
    revalidatePath(LISTENPFAD);
    revalidatePath(verwaltungDetailPfadIntern("sauerstoff", flascheId));
    // Die Flasche steht im Fahrzeugblatt ihres alten und ihres neuen Orts.
    if (altTyp === "fahrzeug") {
      revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", flasche.lagerortId));
    }
    if (neuTyp === "fahrzeug" && lagerortId !== flasche.lagerortId) {
      revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", lagerortId));
    }
    return { ok: true, wert: { id: flascheId } };
  });
}

const MessungSchema = z.object({
  flascheId: z.string().min(1),
  // 0 bar ist ein gültiger Messwert: Eine leere Flasche ist keine fehlende
  // Eingabe, sondern genau der Zustand, den die Ampel melden soll.
  druckBar: z.coerce.number("Der Druck fehlt.").int("Der Druck muss eine ganze Zahl sein.").min(0, "Der Druck darf nicht unter 0 liegen."),
  kommentar: z.string().trim().optional(),
});

/** Diese Action fügt Messungen ausschließlich ein; die Tabelle selbst bleibt
 * bewusst ohne globalen Append-only-Trigger, damit Fehlmessungen korrigierbar sind. */
export async function messungErfassen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = MessungSchema.safeParse(eingabe);
    if (!geparst.success) return fehlerhaft(geparst.error);
    const v = geparst.data;

    if (!flascheExistiert(db, v.flascheId)) {
      return { ok: false, fehler: FLASCHE_FEHLER };
    }

    const id = newId();
    db.insert(o2Messungen).values({
      id,
      flascheId: v.flascheId,
      ts: new Date(),
      druckBar: v.druckBar,
      quelleTyp: "oidc",
      quelleId: viewer.sub,
      kommentar: v.kommentar ?? null,
    }).run();
    revalidatePath(LISTENPFAD);
    revalidatePath(verwaltungDetailPfadIntern("sauerstoff", v.flascheId));
    return { ok: true, wert: { id } };
  });
}
