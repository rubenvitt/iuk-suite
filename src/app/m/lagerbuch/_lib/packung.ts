/**
 * IDA-445 — PACKUNG UND STÜCK. Kein "use client", kein Datenbankzugriff: die Regeln liest der
 * Server (Aktionen), die Verwaltung (Formulare) und der Check („+1 Dose").
 *
 * WAS GILT (Entscheidung 02.12.2026 und Fragebogen 05.12.2026):
 *
 * - Gebucht, gezählt und als Soll geführt wird in `artikel.einheit`. Für einen Artikel, der im
 *   Fahrzeug angebrochen wird, heißt das: Stück.
 * - Umgestellt wird JE ARTIKEL, nicht pauschal. Manches bleibt bewusst als Packung auf dem Fahrzeug,
 *   weil es sich so leichter zählt.
 * - Ein Artikel kann eine Packung tragen („Dose zu 50 Stk."). Im Zählschritt steht dann neben dem
 *   Zähler ein Knopf „+1 Dose", der 50 auf den Zähler legt.
 * - Einheiten kommen aus einer festen Liste plus freier Eingabe.
 */

/**
 * DIE FESTE LISTE. Die Abkürzungen sind die, die im Bestand schon stehen („Stk.", „Pkg.", „Btl.",
 * „Fl."), damit dieselbe Einheit nicht in zwei Schreibweisen entsteht. Frei eingeben bleibt möglich.
 */
export const EINHEITEN = [
  "Stk.", "Pkg.", "Dose", "Btl.", "Fl.", "Rolle", "Paar", "Satz", "Box", "Karton",
] as const;

/** Die Stückeinheit, auf die umgestellt wird, wenn niemand etwas anderes wählt. */
export const STUECK = "Stk.";

/** Mehr Stück passen in keine Packung, die im Sanitätsdienst vorkommt — Schutz vor Tippfehlern. */
export const PACKUNG_MENGE_MAX = 1000;
/** Eine Packung mit einem Stück ist keine: dann ist die Packung das Stück. */
export const PACKUNG_MENGE_MIN = 2;

/** Längste Einheit — passt noch auf den Knopf „+1 …" am Telefon. */
export const EINHEIT_MAX_LAENGE = 12;

export type Packung = { einheit: string; menge: number };

/** Zwei Einheiten sind dieselbe, wenn sie ohne Groß/Klein, Rand-Leerzeichen und Schlusspunkt gleich sind. */
export function gleicheEinheit(a: string, b: string): boolean {
  const norm = (e: string) => e.trim().replace(/\.$/, "").toLocaleLowerCase("de");
  return norm(a) === norm(b);
}

/**
 * Die Packung eines Artikels, oder `null`. Tolerant gegen halbe Zeilen: nur beide Spalten gesetzt
 * und eine Menge ab 2 ergeben eine Packung — eine halbe Angabe zeigt keinen Knopf.
 */
export function packungVon(
  a: { packungEinheit: string | null; packungMenge: number | null },
): Packung | null {
  const einheit = a.packungEinheit?.trim() ?? "";
  const menge = a.packungMenge ?? 0;
  if (einheit === "" || !Number.isInteger(menge) || menge < PACKUNG_MENGE_MIN) return null;
  return { einheit, menge };
}

/** „1 Dose = 50 Stk." — die Angabe am Artikel und im Zählschritt. */
export function packungText(p: Packung, einheit: string): string {
  return `1 ${p.einheit} = ${p.menge} ${einheit}`;
}

/**
 * Prüft eine Packungsangabe aus einem Formular. `null` für beide Felder heißt „keine Packung".
 * Rückgabe: die bereinigte Packung, `null` oder ein Fehlersatz für die Oberfläche.
 */
export function pruefePackung(
  eingabe: { packungEinheit?: string | null; packungMenge?: number | null },
  einheit: string,
): { ok: true; packung: Packung | null } | { ok: false; feld: "packungEinheit" | "packungMenge"; fehler: string } {
  const e = eingabe.packungEinheit?.trim() ?? "";
  const m = eingabe.packungMenge ?? null;
  if (e === "" && m === null) return { ok: true, packung: null };
  if (e === "") return { ok: false, feld: "packungEinheit", fehler: "Bitte angeben, wie die Packung heißt." };
  if (e.length > EINHEIT_MAX_LAENGE) {
    return { ok: false, feld: "packungEinheit", fehler: `Die Packung darf höchstens ${EINHEIT_MAX_LAENGE} Zeichen lang sein.` };
  }
  if (m === null) return { ok: false, feld: "packungMenge", fehler: `Bitte angeben, wie viele ${einheit} in einer ${e} sind.` };
  if (!Number.isInteger(m) || m < PACKUNG_MENGE_MIN || m > PACKUNG_MENGE_MAX) {
    return {
      ok: false, feld: "packungMenge",
      fehler: `Eine ${e} hat ${PACKUNG_MENGE_MIN} bis ${PACKUNG_MENGE_MAX} ${einheit}.`,
    };
  }
  if (gleicheEinheit(e, einheit)) {
    return { ok: false, feld: "packungEinheit", fehler: `Die Packung muss anders heißen als die Einheit (${einheit}).` };
  }
  return { ok: true, packung: { einheit: e, menge: m } };
}

/**
 * DIE UMRECHNUNG BEI DER UMSTELLUNG AUF STÜCK: jede Menge in der alten Einheit mal `faktor`.
 * `null` bleibt `null` (ein Soll ohne „OK bis").
 */
export function umrechnen<T extends number | null>(menge: T, faktor: number): T {
  return (menge === null ? null : menge * faktor) as T;
}

/** Der feste Kommentar der Umstellungsbuchung — wie `CHECK_ABGLEICH` steht er für sich (`_lib/vorgang.ts`). */
export function umstellungsKommentar(alt: string, neu: string, faktor: number): string {
  return `Umstellung auf ${neu} (1 ${alt} = ${faktor} ${neu})`;
}
