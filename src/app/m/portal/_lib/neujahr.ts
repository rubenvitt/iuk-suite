import { wanduhr } from "@/core/zeit";

/**
 * Der Neujahrsgruß auf der Startseite: nur vom 31.12. bis einschließlich 2.1., gerechnet in der
 * Suite-Zone (`core/zeit`). Liefert das neue Jahr oder `null`, wenn gerade kein Gruß dran ist.
 */
export function neujahrsJahr(jetzt: Date): number | null {
  const { jahr, monat, tag } = wanduhr(jetzt.getTime());
  if (monat === 12 && tag === 31) return jahr + 1;
  if (monat === 1 && tag <= 2) return jahr;
  return null;
}
