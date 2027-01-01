import { sql } from "drizzle-orm";
import { z } from "zod";
import "@/core/formular/fehler";
import { einstellung } from "../_db/schema";
import { stammdatenVersion, type Db } from "./stammdaten/daten";

export const einstellungenSchema = z.object({
  fristMinuten: z.number({ error: "Die Änderungsfrist muss eine Zahl sein." }).int("Die Änderungsfrist muss eine ganze Zahl sein.").min(1, "Die Änderungsfrist muss mindestens 1 Minute lang sein.").max(120, "Die Änderungsfrist darf höchstens 120 Minuten lang sein."),
  besatzung: z.boolean(),
  bereitschaft: z.string().trim().min(1, "Name der Bereitschaft fehlt").max(80, "Der Name der Bereitschaft darf höchstens 80 Zeichen lang sein."),
});
export type Einstellungen = z.infer<typeof einstellungenSchema>;
export const EINSTELLUNG_VORGABEN: Einstellungen = { fristMinuten: 15, besatzung: true, bereitschaft: "DRK-Bereitschaft Uelzen" };

export function leseEinstellungen(db: Db): Einstellungen {
  const roh = Object.fromEntries(db.select().from(einstellung).all().map((z) => [z.schluessel, z.wert]));
  const ergebnis = { ...EINSTELLUNG_VORGABEN };
  for (const k of Object.keys(EINSTELLUNG_VORGABEN) as (keyof Einstellungen)[]) {
    if (roh[k] === undefined) continue;
    try {
      const teil = einstellungenSchema.shape[k].safeParse(JSON.parse(roh[k]));
      if (teil.success) (ergebnis as Record<string, unknown>)[k] = teil.data;
    } catch { /* unlesbar → Vorgabe */ }
  }
  return ergebnis;
}

/**
 * Upsert je Schlüssel. Ein unveränderter Wert trifft die `WHEN`-Klauseln der Trigger nicht.
 * Die Trigger `stand_einstellung_*` zählen je Zeile; ein Speichern ist aber EINE Änderung der
 * Stammdaten. Sonst stiege die Version beim ersten Speichern (drei neue Zeilen) einmalig um 3.
 */
export function schreibeEinstellungen(db: Db, e: Einstellungen): void {
  db.transaction((tx) => {
    const vorher = stammdatenVersion(tx);
    for (const [schluessel, wert] of Object.entries(einstellungenSchema.parse(e))) {
      tx.insert(einstellung).values({ schluessel, wert: JSON.stringify(wert) })
        .onConflictDoUpdate({ target: einstellung.schluessel, set: { wert: JSON.stringify(wert) } }).run();
    }
    if (stammdatenVersion(tx) > vorher + 1) tx.run(sql`UPDATE stammdatenstand SET version = ${vorher + 1} WHERE id = 1`);
  });
}
