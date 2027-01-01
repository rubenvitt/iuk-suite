"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { artikel, lagerArtikel, lagerorte, newId } from "../_db/schema";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { BuchungAbgewiesen } from "../_lib/buchungAbgewiesen";
import { HANDLAGER_ID, LAGER_IDS } from "../_lib/konstanten";
import { lagerAus } from "../_lib/lesepfade/lager";
import { PlatzFelder, platzAenderung, pruefePlatzSchraenke } from "../_lib/lagerplatzEingabe";
import { lagerOrte } from "../_lib/lesepfade/orte";
import { revalidiereBestand } from "../_lib/revalidierung";
import { umlagerungAusBereich } from "../_lib/schreibpfade/umlagerung";
import { LAGERWECHSEL_PRAEFIX } from "../_lib/vorgang";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { pruefFehler, SEITE_VERALTET } from "@/core/formular/fehler";

/**
 * IDA-450 — DIE LAGER IN DER VERWALTUNG: welches Lager eine Einheit versorgt, Fach und
 * Mindestmenge im Bund-Lager, und das Umbuchen zwischen den Lagern mit Begründung.
 *
 * Alle drei hinter `requireLagerbuchAdmin` (Entscheidung 05.12.2026: dieselbe Verwaltung für beide
 * Lager), der Riegel steht vor der Validierung.
 */

function eingabeFehler(e: z.ZodError): Extract<ActionErgebnis, { ok: false }> {
  const feldFehler = zodFehler(e);
  return pruefFehler(feldFehler);
}

const VersorgungSchema = z.object({
  einheitId: z.string().min(1),
  lagerId: z.enum(LAGER_IDS),
});

/**
 * Aus welchem Lager eine Einheit nachgefüllt wird. Der Handlager wird als `null` gespeichert —
 * dieselbe Zeile wie vor 0035, damit „nie umgestellt" und „zurückgestellt" gleich aussehen.
 *
 * ⚠️ DER BESTAND BLEIBT, WO ER IST. Was aus dem alten Lager schon an Bord liegt, wird verbraucht
 * (Entscheidung 05.12.2026); nur der nächste Nachschub kommt aus dem neuen Lager.
 */
export async function versorgungslagerSetzen(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = VersorgungSchema.safeParse(eingabe);
    if (!geparst.success) return { ok: false, fehler: SEITE_VERALTET };
    const { einheitId, lagerId } = geparst.data;
    const einheit = db.select({ typ: lagerorte.typ }).from(lagerorte).where(eq(lagerorte.id, einheitId)).get();
    if (!einheit || einheit.typ !== "fahrzeug") return { ok: false, fehler: "Diese Einheit gibt es nicht mehr. Lade die Seite neu." };
    if (!lagerAus(db, lagerId)) return { ok: false, fehler: "Dieses Lager gibt es nicht." };
    db.update(lagerorte)
      .set({ versorgungslagerId: lagerId === HANDLAGER_ID ? null : lagerId })
      .where(eq(lagerorte.id, einheitId)).run();
    // Liste, Detailseite, Bund-Lager-Seite und Check rechnen das Versorgungslager mit — alle
    // stehen in `BESTANDSFLAECHEN`.
    revalidiereBestand();
    return { ok: true };
  });
}

const LagerArtikelSchema = z.object({
  lagerId: z.enum(LAGER_IDS).refine((id) => id !== HANDLAGER_ID, "Im Handlager änderst du das am Artikel."),
  artikelId: z.string().min(1),
  fach: z.string().trim().max(60, "Das Fach darf höchstens 60 Zeichen lang sein."),
  mindestbestand: z.coerce.number().int("Die Mindestmenge muss eine ganze Zahl sein.").min(0, "Die Mindestmenge darf nicht unter 0 liegen.").max(100000, "Die Mindestmenge darf höchstens 100.000 sein."),
  /** IDA-476 — Stammplatz (Schrank, Ebene) und Nachfüllplatz in diesem Lager. */
  ...PlatzFelder,
});

/**
 * Fach und Mindestmenge eines Artikels im Bund-Lager. Für den Handlager stehen beide am Artikel
 * und werden dort gepflegt; hier abgewiesen, damit es keine zweite Wahrheit gibt.
 */
export async function lagerArtikelSpeichern(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = LagerArtikelSchema.safeParse(eingabe);
    if (!geparst.success) return eingabeFehler(geparst.error);
    const v = geparst.data;
    if (!lagerAus(db, v.lagerId)) return { ok: false, fehler: "Dieses Lager gibt es nicht." };
    const art = db.select({ id: artikel.id }).from(artikel).where(eq(artikel.id, v.artikelId)).get();
    if (!art) return { ok: false, fehler: "Diesen Artikel gibt es nicht mehr." };
    const platzFehler = pruefePlatzSchraenke(db, v.lagerId, v);
    if (platzFehler) return pruefFehler(platzFehler);
    const platz = platzAenderung(v);
    const zeile = db.select({ id: lagerArtikel.id }).from(lagerArtikel)
      .where(and(eq(lagerArtikel.lagerId, v.lagerId), eq(lagerArtikel.artikelId, v.artikelId))).get();
    if (zeile) {
      db.update(lagerArtikel).set({ fach: v.fach, mindestbestand: v.mindestbestand, ...platz })
        .where(eq(lagerArtikel.id, zeile.id)).run();
    } else {
      db.insert(lagerArtikel).values({
        id: newId(), lagerId: v.lagerId, artikelId: v.artikelId, fach: v.fach, mindestbestand: v.mindestbestand,
        ...platz,
      }).run();
    }
    // Bund-Lager-Seite und Bestellung lesen Fach und Mindestmenge (beide in `BESTANDSFLAECHEN`).
    revalidiereBestand();
    return { ok: true };
  });
}

const UmbuchenSchema = z.object({
  artikelId: z.string().min(1),
  vonLagerId: z.enum(LAGER_IDS),
  nachLagerId: z.enum(LAGER_IDS),
  menge: z.coerce.number().int("Die Menge muss eine ganze Zahl sein.").positive("Die Menge muss mindestens 1 sein."),
  begruendung: z.string().trim().min(5, "Begründe kurz, warum umgebucht wird (mindestens 5 Zeichen).").max(500, "Die Begründung darf höchstens 500 Zeichen lang sein."),
}).refine((v) => v.vonLagerId !== v.nachLagerId, {
  message: "Von und nach müssen verschiedene Lager sein.", path: ["nachLagerId"],
});

/**
 * UMBUCHEN ZWISCHEN HANDLAGER UND BUND-LAGER — nur in Ausnahmen, mit Begründung (Entscheidung
 * 05.12.2026). FEFO aus dem ganzen Quell-Lager (Schränke eingeschlossen), in die Wurzel des
 * Ziel-Lagers („ohne Schrank"); einsortiert wird dort von Hand. Die Begründung steht als
 * Kommentar an beiden Legs im Journal.
 *
 * ⚠️ ABGEWIESEN, NICHT GEKAPPT: liegt im Quell-Lager weniger, wird nichts gebucht. Eine teilweise
 * Umbuchung ließe die Begründung über eine andere Menge sprechen als die gebuchte.
 */
export async function zwischenLagernUmbuchen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ umgebucht: number }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ umgebucht: number }>> => {
    const geparst = UmbuchenSchema.safeParse(eingabe);
    if (!geparst.success) return eingabeFehler(geparst.error);
    const v = geparst.data;
    const von = lagerAus(db, v.vonLagerId);
    const nach = lagerAus(db, v.nachLagerId);
    if (!von || !nach) return { ok: false, fehler: "Dieses Lager gibt es nicht." };
    const art = db.select({ id: artikel.id, einheit: artikel.einheit }).from(artikel)
      .where(eq(artikel.id, v.artikelId)).get();
    if (!art) return { ok: false, fehler: "Diesen Artikel gibt es nicht mehr." };

    let umgebucht = 0;
    try {
      db.transaction((tx) => {
        umgebucht = umlagerungAusBereich(tx, {
          artikelId: v.artikelId,
          menge: v.menge,
          vonBereich: lagerOrte(tx, von.id),
          nachLagerortId: nach.id,
          quelle: { quelleTyp: "oidc", quelleId: viewer.sub },
          kommentar: v.begruendung,
          referenz: `${LAGERWECHSEL_PRAEFIX}${nach.id}`,
        }).umgelagert;
        if (umgebucht < v.menge) {
          throw new BuchungAbgewiesen(
            `Im ${von.name} liegen nur ${umgebucht} ${art.einheit}`.trimEnd()
            + ". Es wurde nichts umgebucht.",
          );
        }
      });
    } catch (e) {
      return {
        ok: false,
        fehler: e instanceof BuchungAbgewiesen ? e.message : "Das Umbuchen hat nicht geklappt. Versuch es bitte noch einmal.",
      };
    }
    revalidiereBestand();
    return { ok: true, wert: { umgebucht } };
  });
}
