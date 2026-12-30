/**
 * WAS JEMAND ANDERES AN EINEM GERÄT PRÜFT (IDA-368, IDA-520) — rein, ohne Datenbank. Die Prüfungen (MTK,
 * Elektroprüfung …) stehen einmal im Katalog; der Wartungsplan schaltet die üblichen zu, auf Wunsch mit eigenem
 * Intervall, und ein Gerät weicht davon ab. Was man selbst macht, steht in `wartungsplan.ts`.
 *
 * Kein `"use client"` (Falle 6): auch die Akte im Browser rechnet hiermit.
 */
import type { FristStand, FristVorlage, Wer } from "./fristen";

/** Wer eine fremde Prüfung macht. */
export type Fremd = Exclude<Wer, "intern">;

export interface PruefartZeile {
  id: string;
  name: string;
  wer: Fremd;
  monate: number | null;
  stunden: number | null;
  position: number;
}

/** Ein eigenes Intervall statt dem darüber (Katalog, Plan); beide Werte gelten zusammen. */
export interface Takt {
  monate: number | null;
  stunden: number | null;
}

/** Eine Prüfung am Wartungsplan (`art_pruefart`); ohne Zahlen gilt das Intervall des Katalogs. */
export interface PlanPruefart extends Takt {
  pruefartId: string;
}

/** Eine Abweichung des Geräts (`geraet_pruefart`). */
export interface Abweichung extends PlanPruefart {
  an: boolean;
}

export interface PlanPunkt {
  pruefart: PruefartZeile;
  /** Der Wartungsplan hat sie von sich aus. */
  standard: boolean;
  /** Gilt am Gerät (bei `standard` nicht abgewählt, sonst zusätzlich). */
  an: boolean;
  /** Wie oft laut Wartungsplan bzw. Katalog. */
  takt: Takt;
  /** Eigenes Intervall des Geräts. */
  eigenes: Takt | null;
  /** Wie sie am Gerät gilt; `null`, wenn sie dort nicht gilt. */
  vorlage: FristVorlage | null;
}

export const hatTakt = (t: Takt | undefined): t is Takt => !!t && (t.monate !== null || t.stunden !== null);
const nurTakt = (t: Takt): Takt => ({ monate: t.monate, stunden: t.stunden });

/**
 * Alle fremden Prüfungen, die das Gerät betreffen — die des Plans (auch abgewählte) und die zusätzlichen — in der
 * Reihenfolge des Katalogs. Was nicht gilt, hat `vorlage: null`.
 */
export function pruefplan(
  katalog: readonly PruefartZeile[],
  plan: readonly PlanPruefart[],
  abweichungen: readonly Abweichung[],
): PlanPunkt[] {
  const std = new Map(plan.map((p) => [p.pruefartId, p]));
  const ab = new Map(abweichungen.map((a) => [a.pruefartId, a]));
  return [...katalog]
    .sort((x, y) => x.position - y.position || x.name.localeCompare(y.name, "de"))
    .filter((p) => std.has(p.id) || ab.get(p.id)?.an)
    .map((p) => {
      const a = ab.get(p.id);
      const s = std.get(p.id);
      const an = a ? a.an : true;
      const takt = nurTakt(hatTakt(s) ? s : p);
      const eigenes = an && hatTakt(a) ? nurTakt(a) : null;
      const vorlage: FristVorlage | null = an ? { id: p.id, name: p.name, wer: p.wer, ...(eigenes ?? takt), anlass: null } : null;
      return { pruefart: p, standard: !!s, an, takt, eigenes, vorlage };
    });
}

/** Nur was gilt — die Vorlagen für die Fristrechnung. */
export function geltende(plan: readonly PlanPunkt[]): FristVorlage[] {
  return plan.flatMap((p) => (p.vorlage ? [p.vorlage] : []));
}

/** Die fremden Prüfungen mit Stand, für die Akte. */
export const fremdeStaende = (staende: readonly FristStand[]): FristStand[] => staende.filter((f) => f.vorlage.wer !== "intern");
