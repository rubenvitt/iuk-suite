"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { pruefeBarcodeFrei } from "../_db/barcode";
import { getDb, type DB } from "../_db/client";
import { geraete, lagerorte, newId } from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { normalisiereBarcode } from "../_lib/barcode";
import { HIORG_ID_MAX } from "../_lib/grenzen";
import {
  GERAETE_TYPEN,
  istEchterKalendertag,
  istEntnahmebox,
  TAG_REGEX,
} from "../_lib/konstanten";
import { geraetByBarcode } from "../_lib/lesepfade/geraete";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { lagerbuchAbgleichen } from "@/app/m/wartung/_lib/lagerbuchLauf";
import { wartungsakteZuLagerbuch } from "@/app/m/wartung/_lib/bereitstellung";
import { pruefFehler, pruefSatz, SEITE_VERALTET } from "@/core/formular/fehler";

const LISTENPFAD = "/m/lagerbuch/verwaltung/geraete";
const LAGERORT_FEHLER = "Diesen Standort gibt es nicht mehr, oder er ist stillgelegt. Wähl einen anderen.";
const GERAET_FEHLER = "Dieses Gerät gibt es nicht mehr, oder es ist deaktiviert. Lade die Seite neu.";
const BARCODE_FEHLER = "Diesen Barcode hat schon ein anderes Gerät.";

const TagSchema = z.string()
  .regex(TAG_REGEX, "Das Datum ist nicht vollständig. Wähl es im Kalender aus.")
  .refine(istEchterKalendertag, "Dieses Datum gibt es nicht. Wähl es im Kalender aus.");
const OptionalerTagSchema = z.union([z.literal(""), TagSchema]).optional();

const GeraetSchema = z.object({
  id: z.string().min(1).optional(),
  typ: z.enum(GERAETE_TYPEN, { message: "Wähl die Klasse des Geräts." }),
  name: z.string().trim().min(1, "Der Name fehlt."),
  barcode: z.string().trim().optional(),
  /** IDA-541: freiwillig. Fehlt das Feld (Formular von vorher), bleibt der gespeicherte Wert. */
  hiorgId: z.string().trim().max(HIORG_ID_MAX, `Die HiOrg-ID darf höchstens ${HIORG_ID_MAX} Zeichen lang sein.`).optional(),
  lagerortId: z.string().min(1, "Wähl einen Standort."),
  anmerkung: z.string().trim().optional(),
  mtkFaellig: OptionalerTagSchema,
  beschreibung: z.string().trim().optional(),
  ablaufdatum: OptionalerTagSchema,
  /*
   * IDA-411: fragt der Fahrzeug-Check nach dem Selbsttest? OPTIONAL, und ein fehlender Wert ändert
   * beim Bearbeiten NICHTS: ein Formular oder Entwurf von vor IDA-411 kennt das Feld nicht und darf
   * einen gesetzten Schalter nicht still zurücknehmen.
   */
  selbsttest: z.boolean().optional(),
  /*
   * IDA-447: Pflichtgerät im Kurzcheck — jedes Mal dabei statt im Wechsel. Optional aus demselben
   * Grund wie `selbsttest`: ein Formular oder Entwurf von vorher nimmt den Schalter nicht still zurück.
   */
  immerPruefen: z.boolean().optional(),
  /*
   * IDA-441: das Fach auf der Einheit. PFLICHT, sobald das Gerät auf einem Fahrzeug oder in einer
   * Tasche steht — für neue Geräte immer, für bearbeitete, wenn das Formular das Feld schickt. Ein
   * Formular oder Entwurf von vorher kennt es nicht; dann bleibt das Fach, wie es ist (Altdaten
   * ohne Fach bleiben erlaubt, die Verwaltung warnt). Im Handlager gibt es keine Fächer: dort `null`.
   */
  fachLabel: z.string().trim().max(80, "Das Fach darf höchstens 80 Zeichen lang sein.").optional(),
});

const AktivSchema = z.object({
  id: z.string().min(1),
  aktiv: z.boolean(),
});

const UmsetzenSchema = z.object({
  geraetId: z.string().min(1),
  lagerortId: z.string().min(1, "Wähl einen Standort."),
  /** IDA-441: das Fach am neuen Ort; ohne Angabe ist es dort unbekannt (`null`, Warnung). */
  fachLabel: z.string().trim().max(80, "Das Fach darf höchstens 80 Zeichen lang sein.").optional(),
});

const FACH_FEHLER = "Gib das Fach an, in dem das Gerät auf der Einheit liegt.";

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

function barcodeFehler(): FehlerErgebnis {
  return {
    ok: false,
    fehler: BARCODE_FEHLER,
    feldFehler: { barcode: BARCODE_FEHLER },
  };
}

function orNull(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}

function revalidate(id: string) {
  // IDA-477: die Gerätewartung zieht Name, Ort, Fach, HiOrg-ID und Ausmustern sofort nach; wirft nie.
  lagerbuchAbgleichen();
  revalidatePath(LISTENPFAD);
  revalidatePath(verwaltungDetailPfadIntern("geraete", id));
}

export async function geraetSpeichern(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = GeraetSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const id = v.id ?? newId();
    const barcode = orNull(v.barcode);

    try {
      /*
       * ⚠️ DIE ENTNAHMEBOX IST KEIN STANDORT (DRK-314, Codex-Review zu PR #175).
       * Sie ist ein aktiver Lagerort und käme durch die `aktiv`-Probe darunter
       * klaglos durch — die Auswahl im Formular bietet sie zwar nicht an, aber
       * eine Server Action ist ein EIGENER Einstiegspunkt, und eine selbst
       * gebaute Anfrage erreicht sie unabhängig davon, welche Seite sie eingebaut
       * hat. Der Fehlgriff wäre STILL: das Gerät stünde dauerhaft an einem Ort,
       * den kein Check besucht, und verschwände damit aus dem Fahrzeugcheck,
       * ohne dass irgendwo etwas rot wird.
       *
       * Die Box ist ein ZWISCHENZUSTAND für Verbrauchsmaterial, das gleich
       * wieder eingeräumt wird (`_lib/konstanten.ts`) — kein Platz für einen
       * Gegenstand, der geprüft werden muss.
       */
      if (istEntnahmebox(v.lagerortId)) return pruefFehler({ lagerortId: LAGERORT_FEHLER });

      const lagerort = db.select({ id: lagerorte.id, typ: lagerorte.typ }).from(lagerorte)
        .where(and(
          eq(lagerorte.id, v.lagerortId),
          eq(lagerorte.aktiv, true),
        ))
        .get();
      if (!lagerort) return pruefFehler({ lagerortId: LAGERORT_FEHLER });

      // IDA-441 — das Fach. Regel am Schema.
      const aufEinheit = lagerort.typ === "fahrzeug";
      const fachGeschickt = v.fachLabel !== undefined;
      if (aufEinheit && (!v.id || fachGeschickt) && !v.fachLabel) {
        return pruefFehler({ fachLabel: FACH_FEHLER });
      }
      const fach = !aufEinheit
        ? { fachLabel: null }
        : fachGeschickt ? { fachLabel: v.fachLabel || null } : {};

      if (barcode) {
        pruefeBarcodeFrei(
          db,
          barcode,
          v.id ? { tabelle: "geraet", id: v.id } : null,
        );
      }

      const istMedizin = v.typ === "medizin";
      // IDA-477: mit einer Akte in der Gerätewartung führt die Wartung die MTK; das Formular sperrt das Feld.
      const mtkAusWartung = v.id !== undefined && istMedizin && wartungsakteZuLagerbuch(v.id) !== null;
      const felder = {
        typ: v.typ,
        name: v.name,
        barcode,
        lagerortId: v.lagerortId,
        anmerkung: orNull(v.anmerkung),
        ...(mtkAusWartung ? {} : { mtkFaellig: istMedizin ? orNull(v.mtkFaellig) : null }),
        beschreibung: istMedizin ? null : orNull(v.beschreibung),
        ablaufdatum: istMedizin ? null : orNull(v.ablaufdatum),
        ...(v.selbsttest !== undefined ? { selbsttest: v.selbsttest } : {}),
        ...(v.immerPruefen !== undefined ? { immerPruefen: v.immerPruefen } : {}),
        ...(v.hiorgId !== undefined ? { hiorgId: orNull(v.hiorgId) } : {}),
        ...fach,
      };

      if (v.id) {
        db.update(geraete)
          .set(felder)
          .where(eq(geraete.id, v.id))
          .run();
      } else {
        db.insert(geraete).values({
          id,
          aktiv: true,
          createdAt: new Date(),
          ...felder,
        }).run();
      }
    } catch (e) {
      if (e instanceof Error && e.name === "BarcodeKollision") {
        return barcodeFehler();
      }
      return festerFehler("Das Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }

    revalidate(id);
    return { ok: true, wert: { id } };
  });
}

/**
 * Verwaltungscheck: ein Gerät an einen anderen Standort setzen, sonst nichts.
 * Dieselbe Zielregel wie `geraetSpeichern` (aktiver Lagerort, nie die
 * Entnahmebox), aber ausdrücklich NUR `lagerortId` — Typ, Barcode, Fristen und
 * Schalter bleiben, anders als beim Speichern des ganzen Formulars.
 */
export async function geraetUmsetzen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = UmsetzenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const { geraetId, lagerortId, fachLabel } = geparst.data;

    try {
      const geraet = db.select({
        id: geraete.id, lagerortId: geraete.lagerortId, aktiv: geraete.aktiv, fachLabel: geraete.fachLabel,
      })
        .from(geraete)
        .where(eq(geraete.id, geraetId))
        .get();
      if (!geraet || !geraet.aktiv) return festerFehler(GERAET_FEHLER);

      // Die Entnahmebox ist kein Standort (siehe `geraetSpeichern`).
      if (istEntnahmebox(lagerortId)) return pruefFehler({ lagerortId: LAGERORT_FEHLER });
      const ziel = db.select({ id: lagerorte.id, typ: lagerorte.typ }).from(lagerorte)
        .where(and(eq(lagerorte.id, lagerortId), eq(lagerorte.aktiv, true)))
        .get();
      if (!ziel) return pruefFehler({ lagerortId: LAGERORT_FEHLER });

      const alt = db.select({ typ: lagerorte.typ }).from(lagerorte)
        .where(eq(lagerorte.id, geraet.lagerortId))
        .get();

      // IDA-441: ein anderer Ort hat andere Fächer — ohne Angabe ist das Fach dort unbekannt.
      const neuesFach = ziel.typ !== "fahrzeug"
        ? null
        : fachLabel ? fachLabel : lagerortId === geraet.lagerortId ? geraet.fachLabel : null;
      db.update(geraete).set({ lagerortId, fachLabel: neuesFach }).where(eq(geraete.id, geraetId)).run();

      revalidate(geraetId);
      revalidatePath(LISTENPFAD, "layout");
      // Das Gerät steht im Fahrzeugblatt seines alten und seines neuen Orts.
      if (alt?.typ === "fahrzeug") {
        revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", geraet.lagerortId));
      }
      if (ziel.typ === "fahrzeug" && lagerortId !== geraet.lagerortId) {
        revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", lagerortId));
      }
    } catch {
      return festerFehler("Das Gerät konnte nicht umgesetzt werden. Versuch es bitte noch einmal.");
    }
    return { ok: true, wert: { id: geraetId } };
  });
}

export async function setGeraetAktiv(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = AktivSchema.safeParse(eingabe);
    if (!geparst.success) return festerFehler(SEITE_VERALTET);

    try {
      db.update(geraete)
        .set({ aktiv: geparst.data.aktiv })
        .where(eq(geraete.id, geparst.data.id))
        .run();
    } catch {
      return festerFehler("Der Status des Geräts konnte nicht geändert werden. Versuch es bitte noch einmal.");
    }

    revalidate(geparst.data.id);
    return { ok: true };
  });
}

export async function geraetZuBarcode(
  rohwert: string,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string } | null>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string } | null>> => {

    try {
      const barcode = normalisiereBarcode(rohwert);
      if (!barcode) return { ok: true, wert: null };
      return { ok: true, wert: geraetByBarcode(db, barcode) };
    } catch {
      return festerFehler("Das Gerät konnte nicht gesucht werden. Versuch es bitte noch einmal.");
    }
  });
}
