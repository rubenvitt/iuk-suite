/**
 * DER WARTUNGSPLAN (IDA-520) — rein, ohne Datenbank und ohne Uhr. Eine Geräteart hat Schritte, jeder mit eigenem
 * Takt. Am Gerät gibt es daraus EINEN Termin: der früheste Schritt, und alles, was in den 30 Tagen danach fällig wird,
 * kommt mit. So fallen Vierteljahr, Halbjahr und Jahr zusammen, statt dreimal zu mahnen.
 *
 * - Ein Schritt zählt ab seiner letzten Erledigung; nie erledigt ab dem Tag, an dem Gerät und Schritt da sind.
 * - `seit` am Schritt: ein neuer Schritt oder ein kürzerer Takt macht kein Gerät rückwirkend überfällig.
 * - Nach Betriebsstunden: ist die Grenze erreicht, ist der Schritt heute dran.
 * - „Vor Verwendung“ und „Nach Benutzung“ sind eigene Termine, die ein Einsatz auslöst (IDA-369).
 *
 * Alle Listen lesen die Termine als `FristStand` mit den festen Kennungen `wartung`, `einsatz`, `rueckkehr`. Kein
 * `"use client"` (Falle 6): Tafel und Akte rechnen im Browser hiermit.
 */
import {
  ANLASS_NAME, ANLASS_TEXT, BALD_STUNDEN, BALD_TAGE, datum, fristText, plusMonate, plusTage, tageBis,
  type Anlass, type Ereignis, type FristStand, type FristVorlage, type LetzteErledigung, type Stufe,
} from "./fristen";
import { hatTakt, type Takt } from "./pruefplan";

export interface PlanSchritt extends Takt {
  id: string;
  text: string;
  hinweis: string;
  anlass: Anlass | null;
  seit: string | null;
}

/** Wo ein Gerät von einem Schritt abweicht (`geraet_schritt`). */
export interface SchrittAbweichung extends Takt {
  schrittId: string;
  an: boolean;
  seit: string | null;
}

/** Ein Schritt, wie er am Gerät steht; der Takt ist der geltende. */
export interface GeraetSchritt extends PlanSchritt {
  /** Gilt am Gerät. */
  an: boolean;
  /** Ein eigener Schritt des Geräts, nicht aus dem Plan. */
  nurHier: boolean;
  /** Das Gerät hat hier einen anderen Takt als der Plan. */
  abweichend: boolean;
  letzte: LetzteErledigung | null;
  faelligAm: string | null;
  faelligBeiStunden: number | null;
  reststunden: number | null;
}

export type WartungArt = "wartung" | Anlass;
export const WARTUNG_ARTEN: readonly WartungArt[] = ["wartung", "einsatz", "rueckkehr"];

export interface GeraetLage {
  /** Ab wann das Gerät an seinem Plan hängt. */
  start: string;
  stunden: number | null;
  heute: string;
  anlaesse: { einsatz: Ereignis | null; rueckkehr: Ereignis | null } | null;
}

/** Wann ein Schritt nach Zeit fällig ist; `null`, wenn er nur nach Betriebsstunden läuft und schon einmal dran war. */
export function schrittFaellig(s: Takt & { seit: string | null }, letzte: { am: string } | null, start: string): string | null {
  const seit = s.seit ?? "";
  if (!letzte) {
    const ab = start > seit ? start : seit;
    return s.monate ? plusMonate(ab, s.monate) : ab;
  }
  if (!s.monate) return null;
  const am = plusMonate(letzte.am, s.monate);
  return am < seit && letzte.am < seit ? seit : am;
}

function anlassOffen(ereignis: Ereignis | null, letzte: LetzteErledigung | null): boolean {
  // Nachgetragen mit einem Tag vor dem Ereignis zählt nicht, auch wenn es danach erfasst wurde.
  return !!ereignis && (!letzte || letzte.am < ereignis.am || letzte.zeit < ereignis.zeit);
}

/** Die Schritte eines Geräts: die des Plans mit seinen Abweichungen, dann seine eigenen. */
export function geraetSchritte(
  plan: readonly PlanSchritt[],
  eigene: readonly PlanSchritt[],
  abweichungen: readonly SchrittAbweichung[],
  letzte: (schrittId: string) => LetzteErledigung | null,
  lage: GeraetLage,
): GeraetSchritt[] {
  const ab = new Map(abweichungen.map((a) => [a.schrittId, a]));
  return [...plan.map((s) => ({ s, nurHier: false })), ...eigene.map((s) => ({ s, nurHier: true }))].map(({ s, nurHier }) => {
    const a = nurHier ? undefined : ab.get(s.id);
    const abweichend = !s.anlass && hatTakt(a);
    const w: PlanSchritt = abweichend ? { ...s, monate: a.monate, stunden: a.stunden, seit: a.seit ?? s.seit } : s;
    const l = letzte(s.id);
    const ereignis = s.anlass ? lage.anlaesse?.[s.anlass] ?? null : null;
    const faelligBeiStunden = !s.anlass && w.stunden && l?.stunden != null ? l.stunden + w.stunden : null;
    return {
      ...w, an: a ? a.an : true, nurHier, abweichend, letzte: l,
      faelligAm: s.anlass ? (anlassOffen(ereignis, l) ? ereignis!.am : null) : schrittFaellig(w, l, lage.start),
      faelligBeiStunden,
      reststunden: faelligBeiStunden !== null && lage.stunden !== null ? faelligBeiStunden - lage.stunden : null,
    };
  });
}

type Faellig = Takt & { id: string; faelligAm: string | null; reststunden: number | null };

/** Der nächste Termin: das Früheste, und alles, was in den 30 Tagen danach fällig wird, kommt mit. */
export function naechsterTermin<S extends Faellig>(schritte: readonly S[], heute: string): { am: string | null; schritte: S[] } | null {
  if (schritte.length === 0) return null;
  const nachStunden = (s: S) => s.reststunden !== null && s.reststunden <= BALD_STUNDEN;
  const wann = (s: S): string | null => (s.reststunden !== null && s.reststunden <= 0 && (!s.faelligAm || s.faelligAm > heute) ? heute : s.faelligAm);
  const tage = schritte.map(wann).filter((t): t is string => t !== null).sort();
  if (tage.length === 0) {
    const rest = Math.min(...schritte.map((s) => s.reststunden ?? Infinity));
    return { am: null, schritte: schritte.filter((s) => rest === Infinity || (s.reststunden ?? Infinity) <= rest + BALD_STUNDEN) };
  }
  const am = tage[0];
  const stundenZuerst = schritte.some(nachStunden) && am > plusTage(heute, BALD_TAGE);
  const bis = plusTage(stundenZuerst || am < heute ? heute : am, BALD_TAGE);
  const dran = schritte.filter((s) => { const t = wann(s); return nachStunden(s) || (t !== null && t <= bis); });
  return { am: stundenZuerst ? heute : am, schritte: dran };
}

const eigeneVorlage = (id: WartungArt, name: string, anlass: Anlass | null): FristVorlage => ({ id, name, wer: "intern", monate: null, stunden: null, anlass });

function juengste(schritte: readonly GeraetSchritt[]): LetzteErledigung | null {
  return schritte.map((s) => s.letzte).filter((l): l is LetzteErledigung => l !== null)
    .sort((a, b) => b.am.localeCompare(a.am) || b.zeit - a.zeit)[0] ?? null;
}

/** Was man an diesem Gerät selbst macht, als Fristen: die Wartung und, wo es sie gibt, vor und nach dem Einsatz. */
export function eigeneStaende(alle: readonly GeraetSchritt[], kiste: boolean, heute: string): FristStand[] {
  const an = alle.filter((s) => s.an);
  const staende: FristStand[] = [];
  const frist = an.filter((s) => !s.anlass);
  const t = naechsterTermin(frist, heute);
  if (t) {
    const daten = t.schritte.map((s) => s.faelligAm).filter((x): x is string => x !== null).sort();
    const rest = t.schritte.map((s) => s.reststunden).filter((x): x is number => x !== null);
    const faelligAm = daten[0] ?? null;
    const reststunden = rest.length ? Math.min(...rest) : null;
    const tage = faelligAm ? tageBis(faelligAm, heute) : null;
    const stufe: Stufe = (tage !== null && tage < 0) || (reststunden !== null && reststunden <= 0) ? "ueberfaellig"
      : (tage !== null && tage <= BALD_TAGE) || (reststunden !== null && reststunden <= BALD_STUNDEN) ? "bald" : "ok";
    staende.push({
      vorlage: eigeneVorlage("wartung", kiste ? "Durchzählen" : "Wartung", null),
      letzte: juengste(frist), faelligAm,
      faelligBeiStunden: t.schritte.map((s) => s.faelligBeiStunden).filter((x): x is number => x !== null).sort((a, b) => a - b)[0] ?? null,
      reststunden, stufe, text: fristText(faelligAm, reststunden, heute),
      schritte: t.schritte.map((s) => s.id), umfang: kiste ? "" : umfang(t.schritte),
    });
  }
  for (const anlass of ["einsatz", "rueckkehr"] as const) {
    const l = an.filter((s) => s.anlass === anlass);
    if (l.length === 0) continue;
    const offen = l.filter((s) => s.faelligAm !== null);
    const am = offen[0]?.faelligAm ?? null;
    staende.push({
      vorlage: eigeneVorlage(anlass, ANLASS_NAME[anlass], anlass), letzte: juengste(l), faelligAm: am, faelligBeiStunden: null, reststunden: null,
      stufe: am ? "ueberfaellig" : "ok",
      text: am ? `${anlass === "einsatz" ? "eingesetzt" : "zurück"} am ${datum(am)}` : ANLASS_TEXT[anlass],
      schritte: (am ? offen : l).map((s) => s.id), umfang: "",
    });
  }
  return staende;
}

/**
 * Welche Wartung am Gerät läuft: die gewünschte, sonst die fällige auf Anlass, sonst die nach Plan. Eine unbekannte
 * Kennung (ein Link von vor IDA-520) zählt wie keine.
 */
export function wartungAmGeraet(staende: readonly FristStand[], gewuenscht?: string | null): FristStand | null {
  const selbst = staende.filter((f) => f.vorlage.wer === "intern");
  if (gewuenscht && (WARTUNG_ARTEN as readonly string[]).includes(gewuenscht)) return selbst.find((f) => f.vorlage.id === gewuenscht) ?? null;
  return selbst.find((f) => f.vorlage.anlass && f.stufe !== "ok") ?? selbst.find((f) => !f.vorlage.anlass) ?? selbst[0] ?? null;
}

// ---------------------------------------------------------------- Wörter

/** Die Spalten der Tafel und die Wahl „Wie oft“. */
export const INTERVALLE = [1, 3, 6, 12, 24] as const;

const JE: Record<number, string> = { 1: "Jeden Monat", 3: "Jedes Vierteljahr", 6: "Jedes Halbjahr", 12: "Jedes Jahr", 24: "Alle 2 Jahre" };
const KURZ: Record<number, string> = { 1: "Monat", 3: "Vierteljahr", 6: "Halbjahr", 12: "Jahr", 24: "2 Jahre" };

export const jeText = (monate: number): string => JE[monate] ?? (monate % 12 === 0 ? `Alle ${monate / 12} Jahre` : `Alle ${monate} Monate`);
export const kurzText = (monate: number): string => KURZ[monate] ?? (monate % 12 === 0 ? `${monate / 12} Jahre` : `${monate} Monate`);

/** „jedes Vierteljahr“, „jedes Jahr oder alle 100 Betriebsstunden“, „vor jeder Verwendung“. */
export function oft(s: Takt & { anlass?: Anlass | null }): string {
  if (s.anlass) return ANLASS_TEXT[s.anlass];
  const teile = [s.monate ? jeText(s.monate).replace(/^./, (c) => c.toLowerCase()) : null, s.stunden ? `alle ${s.stunden} Betriebsstunden` : null];
  return teile.filter(Boolean).join(" oder ");
}

export const und = (l: readonly string[]): string => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} und ${l[l.length - 1]}`);

/** „Vierteljahr und Halbjahr“ — die Takte dieser Schritte, häufige zuerst. */
export function umfang(schritte: readonly Takt[]): string {
  const monate = [...new Set(schritte.flatMap((s) => (s.monate ? [s.monate] : [])))].sort((a, b) => a - b).map(kurzText);
  const stunden = [...new Set(schritte.flatMap((s) => (!s.monate && s.stunden ? [s.stunden] : [])))].sort((a, b) => a - b).map((h) => `${h} Betriebsstunden`);
  return und([...monate, ...stunden]);
}

// ---------------------------------------------------------------- Das Wartungsjahr

export interface JahrTermin<S> { titel: string; schritte: S[] }

/** Ein Jahr nach Plan: nach wie vielen Monaten welche Schritte zusammenkommen. */
export function planJahr<S extends Takt>(schritte: readonly S[]): JahrTermin<S>[] {
  const nachZeit = schritte.filter((s) => s.monate);
  if (nachZeit.length === 0) return [];
  const max = Math.min(120, Math.max(12, ...nachZeit.map((s) => s.monate!)));
  const monate = [...new Set(nachZeit.flatMap((s) => Array.from({ length: Math.floor(max / s.monate!) }, (_, i) => (i + 1) * s.monate!)))].sort((a, b) => a - b);
  return monate.map((m) => ({
    titel: m % 12 === 0 ? (m === 12 ? "1 Jahr" : `${m / 12} Jahre`) : m === 1 ? "1 Monat" : `${m} Monate`,
    schritte: nachZeit.filter((s) => m % s.monate! === 0),
  }));
}

/** Die Termine eines Geräts in den nächsten zwölf Monaten, wenn jeder eingehalten wird. */
export function vorschau<S extends Takt & { id: string; faelligAm: string | null }>(schritte: readonly S[], heute: string): JahrTermin<S>[] {
  const ergebnis: JahrTermin<S>[] = [];
  const ende = plusMonate(heute, 12);
  let stand = schritte.filter((s) => s.monate && s.faelligAm).map((s) => ({ ...s, reststunden: null }));
  for (let i = 0; i < 14; i++) {
    const t = naechsterTermin(stand, heute);
    if (!t?.am || t.am > ende) break;
    const am = t.am < heute ? heute : t.am;
    const ids = new Set(t.schritte.map((s) => s.id));
    ergebnis.push({ titel: datum(am).replace(/\.20(\d\d)$/, ".$1"), schritte: schritte.filter((s) => ids.has(s.id)) });
    stand = stand.map((s) => (ids.has(s.id) ? { ...s, faelligAm: plusMonate(am, s.monate!) } : s));
  }
  return ergebnis;
}
