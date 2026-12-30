import { widerrufenAb } from "@/core/konto/widerruf";

/**
 * NACH „VON ALLEN GERÄTEN ABMELDEN“ VERLANGT DIE NÄCHSTE ANMELDUNG DEN PASSKEY (IDA-516).
 *
 * Die Epoche beendet die Sitzungen der Suite, nicht die von Pocket ID im Browser des anderen Geräts. Lebt die noch,
 * meldete ein Klick auf „Anmelden“ dort wortlos wieder an. `auth_time` im ID-Token sagt, wann sich die Person bei
 * Pocket ID wirklich ausgewiesen hat; liegt das vor der Epoche, geht es zurück auf `/login`, und der nächste Versuch
 * läuft mit `prompt=login`.
 *
 * Ohne `auth_time` wird angemeldet wie bisher: Pocket ID setzt den Claim immer, und ein anderer Anbieter ohne ihn
 * sperrte die Person sonst für immer aus. Aus dem Browser lässt er sich nicht weglassen, das ID-Token kommt vom
 * Token-Endpunkt.
 */
export function brauchtPasskey(sub: unknown, authTime: unknown): boolean {
  if (typeof sub !== "string" || typeof authTime !== "number") return false;
  const ab = widerrufenAb(sub);
  return ab !== null && authTime < ab;
}

/** `/login` mit der Aufforderung zum Passkey; das Ziel der Anmeldung bleibt erhalten (die Allowlist prüft es dort wieder). */
export function neuanmeldungPfad(ziel: string | undefined): string {
  return `/login?${new URLSearchParams({ neu: "1", ...(ziel ? { callbackUrl: ziel } : {}) })}`;
}
