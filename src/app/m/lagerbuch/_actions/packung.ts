"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { artikel, buchungen, newId, sollPositionen, templatePositionen } from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { revalidiereBestand } from "../_lib/revalidierung";
import {
  EINHEIT_MAX_LAENGE, gleicheEinheit, PACKUNG_MENGE_MAX, PACKUNG_MENGE_MIN, packungVon, STUECK,
  umstellungsKommentar,
} from "../_lib/packung";
import { restJeChargeUndOrt } from "../_lib/lesepfade/bestand";
import { UMSTELLUNG_PRAEFIX } from "../_lib/vorgang";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { pruefFehler } from "@/core/formular/fehler";

/**
 * IDA-445 — EINEN ARTIKEL VON PACKUNG AUF STÜCK UMSTELLEN.
 *
 * Aus „BZ-Teststreifen, Einheit Dose" wird „BZ-Teststreifen, Einheit Stk., Packung Dose zu 50". In
 * EINER Transaktion wird jede Menge, die in der alten Einheit steht, mit dem Faktor multipliziert:
 *
 * - der Bestand: je Charge und Ort eine Korrektur um Rest × (Faktor − 1), Referenz
 *   `umstellung:<artikelId>`. Das Journal ist append-only, eine Umrechnung der alten Zeilen gibt es
 *   nicht — deshalb steht die Umstellung als eigene Zeile darin;
 * - das Soll und „OK bis" an jeder Einheit und in jeder Vorlage (auch Grabsteine, damit ein späterer
 *   Sync nichts in der alten Einheit zurückbringt);
 * - der Mindestbestand.
 *
 * ⚠️ NUR EINMAL JE ARTIKEL. Trägt der Artikel schon eine Packung, ist er umgestellt; ein zweiter
 * Lauf multiplizierte noch einmal. Wer die Packung ändern will (Dose zu 100 statt 50), tut das in
 * den Stammdaten, ohne Umrechnung.
 *
 * ⚠️ WAS NICHT UMGERECHNET WIRD, und das ist hingenommen: alte Check-Ergebnisse und alte
 * Journalzeilen bleiben in der alten Einheit stehen, und die Statistik zeigt den Verbrauch vor der
 * Umstellung in Packungen, danach in Stück. Ein Entwurf eines laufenden Checks auf einem Gerät
 * verwirft seine Zählung dieses Artikels beim nächsten Laden (`CheckFlow.tsx`, Einheit im Entwurf).
 */
const UmstellSchema = z.object({
  artikelId: z.string().min(1),
  /** Wie viele Stück in einer Packung der bisherigen Einheit sind. */
  faktor: z.coerce.number().int()
    .min(PACKUNG_MENGE_MIN, `In einer Packung müssen mindestens ${PACKUNG_MENGE_MIN} sein.`)
    .max(PACKUNG_MENGE_MAX, `In einer Packung dürfen höchstens ${PACKUNG_MENGE_MAX} sein.`),
  /** Die neue Einheit; Standard „Stk.". */
  einheit: z.string().trim().min(1, "Die Einheit fehlt.")
    .max(EINHEIT_MAX_LAENGE, `Die Einheit darf höchstens ${EINHEIT_MAX_LAENGE} Zeichen lang sein.`).optional(),
});

export type Umstellung = { umgebucht: number; soll: number };

export async function stelleAufStueckUm(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<Umstellung>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<Umstellung>> => {
    let v: z.output<typeof UmstellSchema>;
    try {
      v = UmstellSchema.parse(eingabe);
    } catch (e) {
      const feldFehler = zodFehler(e);
      return pruefFehler(feldFehler);
    }
    const neu = v.einheit ?? STUECK;

    const ergebnis = db.transaction((tx): ActionErgebnis<Umstellung> => {
      const a = tx.select().from(artikel).where(eq(artikel.id, v.artikelId)).get();
      if (!a) return { ok: false, fehler: "Den Artikel gibt es nicht mehr." };
      if (packungVon(a)) {
        return { ok: false, fehler: `„${a.name}“ ist schon umgestellt (${a.packungEinheit} zu ${a.packungMenge} ${a.einheit}).` };
      }
      if (gleicheEinheit(a.einheit, neu)) {
        return {
          ok: false, fehler: `„${a.name}“ wird schon in ${a.einheit} gezählt.`,
          feldFehler: { einheit: "Bitte eine andere Einheit als die bisherige wählen." },
        };
      }
      const f = v.faktor;
      const ts = new Date();
      const referenz = `${UMSTELLUNG_PRAEFIX}${a.id}`;
      const kommentar = umstellungsKommentar(a.einheit, neu, f);

      let umgebucht = 0;
      for (const [chargeId, jeOrt] of restJeChargeUndOrt(tx, a.id)) {
        for (const [lagerortId, rest] of jeOrt) {
          if (rest === 0) continue;
          tx.insert(buchungen).values({
            id: newId(), ts, typ: "korrektur", artikelId: a.id, chargeId, lagerortId,
            menge: rest * (f - 1), quelleTyp: "oidc", quelleId: viewer.sub, referenz, kommentar,
          }).run();
          umgebucht++;
        }
      }

      const soll = tx.update(sollPositionen)
        .set({ soll: sql`${sollPositionen.soll} * ${f}`, sollMax: sql`${sollPositionen.sollMax} * ${f}` })
        .where(eq(sollPositionen.artikelId, a.id)).run().changes;
      tx.update(templatePositionen)
        .set({ soll: sql`${templatePositionen.soll} * ${f}`, sollMax: sql`${templatePositionen.sollMax} * ${f}` })
        .where(eq(templatePositionen.artikelId, a.id)).run();

      tx.update(artikel).set({
        einheit: neu, packungEinheit: a.einheit, packungMenge: f, mindestbestand: a.mindestbestand * f,
      }).where(eq(artikel.id, a.id)).run();

      return { ok: true, wert: { umgebucht, soll } };
    });

    // Bestand, Soll und Einheit ändern sich — alle Bestandsflächen (die Einheiten gehören dazu),
    // dazu die Vorlagen, deren Soll mitgerechnet wurde.
    if (ergebnis.ok) {
      revalidiereBestand();
      revalidatePath("/m/lagerbuch/verwaltung/vorlagen");
    }
    return ergebnis;
  });
}
