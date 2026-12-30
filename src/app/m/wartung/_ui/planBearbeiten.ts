/** Der Wartungsplan, wie ihn die Verwaltung im Browser hält (IDA-520). Rein, ohne `"use client"` (Falle 6). */
import { randomId } from "@/core/zufallsId";
import type { PlanEingabe } from "../_lib/eingabe";
import type { Fremd, PruefartZeile } from "../_lib/pruefplan";
import { hatTakt } from "../_lib/pruefplan";
import type { ArtDTO } from "../_lib/typen";
import type { Vorlage } from "../_lib/vorlagen";
import type { PlanSchritt } from "../_lib/wartungsplan";

export interface PlanPruefung { id: string; name: string; wer: Fremd; monate: number | null; stunden: number | null }
export interface PlanStand {
  name: string;
  ikone: string;
  stundenPflicht: boolean;
  kiste: boolean;
  schritte: PlanSchritt[];
  pruefungen: PlanPruefung[];
}

export function planAusArt(a: ArtDTO, katalog: readonly PruefartZeile[]): PlanStand {
  return {
    name: a.name, ikone: a.ikone, stundenPflicht: a.stundenPflicht, kiste: a.kiste,
    schritte: a.schritte.map((s) => ({ id: s.id, text: s.text, hinweis: s.hinweis, monate: s.monate, stunden: s.stunden, anlass: s.anlass, seit: s.seit })),
    pruefungen: a.pruefungen.flatMap((p) => {
      const k = katalog.find((x) => x.id === p.pruefartId);
      if (!k) return [];
      const t = hatTakt(p) ? p : k;
      return [{ id: k.id, name: k.name, wer: k.wer, monate: t.monate, stunden: t.stunden }];
    }),
  };
}

export const planAusVorlageNeu = (v: Vorlage, heute: string): PlanStand => ({
  name: v.name, ikone: v.ikone, stundenPflicht: v.stundenPflicht, kiste: v.kiste,
  schritte: v.schritte.map((s) => ({ ...s, id: randomId(), seit: heute })),
  pruefungen: v.pruefungen.map((p) => ({ ...p, id: randomId(), stunden: null })),
});

/** Eine Kopie: neue Schritte, dieselben Prüfungen des Katalogs. */
export const planKopie = (p: PlanStand, heute: string): PlanStand => ({ ...p, name: `${p.name.slice(0, 54)} Kopie`, schritte: p.schritte.map((s) => ({ ...s, id: randomId(), seit: heute })) });

export const LEERER_PLAN: PlanStand = { name: "Neuer Wartungsplan", ikone: "wrench", stundenPflicht: false, kiste: false, schritte: [], pruefungen: [] };

/**
 * Was hinausgeht: gespeichert wird beim Tippen, ein gerade leeres Feld behält also seinen letzten Wortlaut. Eine
 * Prüfung ohne Namen bleibt so lange draußen.
 */
export function planFuerServer(p: PlanStand, zuletzt: PlanStand): PlanEingabe {
  const text = new Map(zuletzt.schritte.map((s) => [s.id, s.text]));
  const name = new Map(zuletzt.pruefungen.map((s) => [s.id, s.name]));
  return {
    ...p,
    name: p.name.trim() || zuletzt.name,
    schritte: p.schritte.map((s) => ({ ...s, text: s.text.trim() || text.get(s.id) || "Schritt" })),
    pruefungen: p.pruefungen.map((x) => ({ ...x, name: x.name.trim() || name.get(x.id) || "" })).filter((x) => x.name && (x.monate !== null || x.stunden !== null)),
  };
}
