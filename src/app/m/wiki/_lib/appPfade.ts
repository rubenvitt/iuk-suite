/**
 * Pfade der App, die nur die Oberfläche kennt (die geteilten stehen in `pfade.ts`). Ohne `"use client"` (Falle 6).
 */
import { seitePfad } from "./pfade";

/** Seite anlegen, auf oberster Ebene oder unter `elternId`. */
export function neuPfad(bereichSlug: string, elternId?: string | null): string {
  return `/neu?bereich=${encodeURIComponent(bereichSlug)}${elternId ? `&eltern=${encodeURIComponent(elternId)}` : ""}`;
}

export function bearbeitenPfad(bereichSlug: string, seitenSlug: string): string {
  return `${seitePfad(bereichSlug, seitenSlug)}/bearbeiten`;
}

export const PAPIERKORB_PFAD = "/papierkorb";
export const BEREICHE_PFAD = "/bereiche";
export const GRUPPEN_PFAD = "/gruppen";
