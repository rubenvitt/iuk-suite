/**
 * DIE GRUPPEN EINER LAUFENDEN SITZUNG — frisch aus Pocket ID, ohne Neuanmeldung.
 *
 * Bis hierhin standen die Gruppen nur im Sitzungs-Token und wurden erst bei der
 * nächsten Token-Erneuerung (`refresh.ts`, Takt ≈ Lebensdauer des Access-Tokens,
 * bei Pocket ID eine Stunde) neu gelesen. Wer eine neue Gruppe bekam, sah das
 * neue Modul also bis zu einer Stunde lang nicht — praktisch: erst nach
 * Ab- und Anmeldung.
 *
 * Dieser Abgleich fragt die Gruppen der Person über die Admin-API
 * (`GET /api/admin/users/{sub}/groups`, derselbe Weg wie Portal → Verwaltung → Rechte)
 * und legt sie über `token.groups`. Er rotiert KEIN Refresh-Token und darf
 * deshalb auf jedem Pfad laufen, auch aus einer Server Component, deren
 * `Set-Cookie` verworfen wird (Kopfkommentar `config.ts`): dort wirkt das
 * Ergebnis eben nur für diese Anfrage, und der Proxy schreibt es beim nächsten
 * Seitenaufruf ins Cookie.
 *
 * TAKT: höchstens ein Abruf je Person und `FRISCHE_MS`, prozesslokal gemerkt.
 * Eine Änderung über die Rechte-Seite der Suite vergisst den Eintrag sofort
 * (`gruppenVergessen`), wirkt dort also beim nächsten Aufruf.
 *
 * AUSFALL: Nur eine 200er-Antwort mit Gruppenliste ersetzt die Gruppen. Nicht
 * eingerichtet, nicht erreichbar, 404, Zeitüberschreitung — dann bleiben die
 * Gruppen aus dem Token stehen (Verhalten wie vorher), und der Abruf ruht
 * `FEHLERSPERRE_MS`, damit ein hängender Anbieter nicht jede Anfrage um die
 * Zeitgrenze verlängert. Ein 404 nimmt bewusst KEINE Rechte weg: eine falsch
 * gesetzte API-Adresse sähe genauso aus und sperrte alle aus. Den Entzug einer
 * gelöschten oder gesperrten Person erledigt weiter `refresh.ts`
 * (`invalid_grant` → Sitzung verworfen).
 *
 * GRENZE wie beim Gedächtnis in `refresh.ts`: prozesslokal. Bei mehreren
 * Repliken gilt die Frist je Replik, das Ergebnis bleibt richtig.
 */

type EnvLike = Record<string, string | undefined>;

export type GruppenTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** So lange gilt ein abgefragter Stand. */
export const FRISCHE_MS = 60_000;
/** So lange ruht der Abruf nach einem Fehlschlag. */
export const FEHLERSPERRE_MS = 30_000;
/** Budget für den Abruf — er liegt im Anfragepfad. */
export const ZEITGRENZE_MS = 2_000;

type Eintrag =
  | { art: "laufend"; ergebnis: Promise<string[] | null>; seitMs: number }
  | { art: "ok"; gruppen: string[]; seitMs: number }
  | { art: "fehler"; seitMs: number };

export type GruppenGedaechtnis = Map<string, Eintrag>;

/** Auf `globalThis` wie das Gedächtnis in `refresh.ts` (dort die Begründung): sonst vergäße die
 *  Rechte-Seite nur den Stand ihres eigenen Bündels, nicht den des Proxys. */
const GEDAECHTNIS_SCHLUESSEL = Symbol.for("iuk.core.auth.gruppenAbgleich");
type MitGedaechtnis = typeof globalThis & { [GEDAECHTNIS_SCHLUESSEL]?: GruppenGedaechtnis };
const gemeinsamesGedaechtnis: GruppenGedaechtnis = ((globalThis as MitGedaechtnis)[GEDAECHTNIS_SCHLUESSEL] ??= new Map());

export type AbgleichOptionen = {
  env?: EnvLike;
  transport?: GruppenTransport;
  jetzt?: () => number;
  gedaechtnis?: GruppenGedaechtnis;
  zeitgrenzeMs?: number;
};

const standardTransport: GruppenTransport = (url, init) => fetch(url, init);

function zugang(env: EnvLike): { basis: string; apiKey: string } | null {
  const basis = (env.POCKET_ID_API_URL?.trim() || env.POCKET_ID_ISSUER || "").trim().replace(/\/+$/, "");
  const apiKey = (env.POCKET_ID_API_KEY ?? "").trim();
  return basis === "" || apiKey === "" ? null : { basis, apiKey };
}

/** Kennungen, die nicht aus Pocket ID stammen (Dev-Login `dev:<email>`), werden nie abgefragt. */
function istPocketIdKennung(sub: unknown): sub is string {
  return typeof sub === "string" && sub !== "" && !sub.startsWith("dev:");
}

/** Gruppennamen aus der Antwort — genau das, was Pocket ID als `groups`-Claim ausgibt (`group.Name`). */
export function gruppenNamenAus(roh: unknown): string[] | null {
  if (!Array.isArray(roh)) return null;
  const namen: string[] = [];
  for (const g of roh) {
    if (typeof g !== "object" || g === null) return null;
    const name = (g as Record<string, unknown>).name;
    if (typeof name !== "string" || name.trim() === "") return null;
    namen.push(name.trim());
  }
  return namen;
}

async function abfragen(
  sub: string,
  basis: string,
  apiKey: string,
  transport: GruppenTransport,
  zeitgrenzeMs: number,
): Promise<string[] | null> {
  try {
    const antwort = await transport(`${basis}/api/admin/users/${encodeURIComponent(sub)}/groups`, {
      method: "GET",
      headers: { "X-API-KEY": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(zeitgrenzeMs),
    });
    if (!antwort.ok) return null;
    return gruppenNamenAus(await antwort.json());
  } catch {
    return null;
  }
}

/**
 * Die aktuellen Gruppen der Person, oder `null`, wenn es keinen verlässlichen
 * Stand gibt — dann bleiben die Gruppen aus dem Token. Wirft nie.
 */
export async function aktuelleGruppen(sub: unknown, optionen: AbgleichOptionen = {}): Promise<string[] | null> {
  const {
    env = process.env,
    transport = standardTransport,
    jetzt = () => Date.now(),
    gedaechtnis = gemeinsamesGedaechtnis,
    zeitgrenzeMs = ZEITGRENZE_MS,
  } = optionen;
  if (!istPocketIdKennung(sub)) return null;
  const z = zugang(env);
  if (!z) return null;

  const jetztMs = jetzt();
  const eintrag = gedaechtnis.get(sub);
  if (eintrag?.art === "laufend") return eintrag.ergebnis;
  if (eintrag?.art === "ok" && jetztMs - eintrag.seitMs < FRISCHE_MS) return eintrag.gruppen;
  if (eintrag?.art === "fehler" && jetztMs - eintrag.seitMs < FEHLERSPERRE_MS) {
    return null;
  }

  const ergebnis = abfragen(sub, z.basis, z.apiKey, transport, zeitgrenzeMs);
  const eigener: Eintrag = { art: "laufend", ergebnis, seitMs: jetztMs };
  gedaechtnis.set(sub, eigener);
  const gruppen = await ergebnis;
  // Nur übernehmen, wenn noch der EIGENE Eintrag steht — sonst überschriebe ein
  // Abruf von VOR der Änderung den frischen Stand oder verdrängte einen jüngeren
  // Abruf, der noch läuft (IDA-516).
  if (gedaechtnis.get(sub) === eigener) {
    gedaechtnis.set(sub, gruppen ? { art: "ok", gruppen, seitMs: jetzt() } : { art: "fehler", seitMs: jetzt() });
  }
  return gruppen;
}

/** Nach einer Rechteänderung: der nächste Aufruf der Person fragt neu. */
export function gruppenVergessen(sub: string, gedaechtnis: GruppenGedaechtnis = gemeinsamesGedaechtnis): void {
  gedaechtnis.delete(sub);
}

/** Gleiche Menge, Reihenfolge egal — dann bleibt das Token unangetastet. */
export function gleicheGruppen(a: readonly string[] | undefined, b: readonly string[]): boolean {
  if (!a || a.length !== b.length) return false;
  const menge = new Set(a);
  return b.every((g) => menge.has(g));
}
