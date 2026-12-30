import { personMarke } from "./ablage";

/** Antwortet mit `{ person }`, der Marke zu den Cookies der Anfrage (`app/api/auth/person/route.ts`). */
export const PERSON_PFAD = "/api/auth/person";

/**
 * Ist vor dem Gerät noch die Person, für die diese Seite gebaut wurde? Der Server antwortet, weil nur er die
 * (httpOnly-)Cookies von jetzt sieht. Keine Antwort heißt `false`: dann wartet die Sendung weiter.
 *
 * `null`, wenn die Seite keine Marke trägt. Das Wurzel-Layout setzt sie immer; ohne sie läuft nur ein Test.
 */
export function nochDieselbePerson(): Promise<boolean> | null {
  const marke = personMarke();
  if (marke === null) return null;
  return frage(marke);
}

async function frage(marke: string): Promise<boolean> {
  try {
    const r = await fetch(PERSON_PFAD, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return false;
    return ((await r.json()) as { person?: unknown }).person === marke;
  } catch {
    return false;
  }
}
