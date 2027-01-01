/**
 * Die Eingabeform einer Umfrage, wie `umfrageSpeichern` sie annimmt — ohne Datenbank, damit auch der Baukasten
 * (Client) sie lesen kann. `schreiben.ts` reicht sie an Server Actions und Seed weiter.
 */
import { z } from "zod";
import { fragenSchema } from "./fragen";

export const MAX_TITEL = 200;
export const MAX_RAHMENTEXT = 5000;

export const umfrageTitel = z.string().trim().min(1, "Gib einen Titel an.").max(MAX_TITEL, `Der Titel darf höchstens ${MAX_TITEL} Zeichen lang sein.`);

export const umfrageEingabe = z.object({
  titel: umfrageTitel,
  einleitung: z.string().trim().max(MAX_RAHMENTEXT, `Die Einleitung darf höchstens ${MAX_RAHMENTEXT} Zeichen lang sein.`),
  abschluss: z.string().trim().max(MAX_RAHMENTEXT, `Der Abschluss darf höchstens ${MAX_RAHMENTEXT} Zeichen lang sein.`),
  fragen: fragenSchema,
  frist: z.number().int().positive().nullish(),
});
export type UmfrageEingabe = z.infer<typeof umfrageEingabe>;

/**
 * Kanonische Form eines Umfragestands, so wie der Server ihn ablegt (getrimmt, Schlüssel in Schema-Reihenfolge,
 * fremde Felder weg): zwei Stände, die der Server gleich speichern würde, haben dieselbe Signatur. `null`, wenn
 * der Server den Stand so nicht annähme.
 */
export function umfrageSignatur(stand: unknown): string | null {
  const r = umfrageEingabe.safeParse(stand);
  return r.success ? JSON.stringify({ ...r.data, frist: r.data.frist ?? null }) : null;
}
