/**
 * Zeit- und Mengenangaben der Oberfläche, in der Suite-Zone (`core/zeit`, je Aufruf aufgelöst). Rein, ohne
 * `"use client"` (Falle 6): Server Components und Client-Inseln lesen dieselben.
 */
import { zeitFormat } from "@/core/zeit";

const TAG = zeitFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" });
const UHR = zeitFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
const DATUM = zeitFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** „heute, 18:12“, „gestern, 09:05“ oder „03.12.2026, 18:12“. */
export function wann(ms: number, jetzt: number = Date.now()): string {
  const tag = TAG.format(ms);
  if (tag === TAG.format(jetzt)) return `heute, ${UHR.format(ms)}`;
  if (tag === TAG.format(jetzt - 86_400_000)) return `gestern, ${UHR.format(ms)}`;
  return `${DATUM.format(ms)}, ${UHR.format(ms)}`;
}

/** Nur das Datum, „03.12.2026“. */
export function datum(ms: number): string {
  return DATUM.format(ms);
}

/** „840 KB“, „1,2 MB“. */
export function groesse(bytes: number): string {
  const kb = bytes / 1024;
  return kb < 1000 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

/** „1 Fassung“, „3 Fassungen“. */
export function fassungen(n: number): string {
  return n === 1 ? "1 Fassung" : `${n} Fassungen`;
}
