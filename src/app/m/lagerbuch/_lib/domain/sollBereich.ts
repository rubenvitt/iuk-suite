/**
 * DAS SOLL MIT „OK BIS" — IDA-247. Kein "use client", kein Datenbankzugriff:
 * dieselben drei Funktionen lesen die Check-Insel im Browser, der Abschluss auf
 * dem Server, die Detailseite und die Editoren.
 *
 * Das Soll bleibt die Zahl, auf die nachgefuellt wird. `sollMax` ist die
 * optionale Obergrenze darueber: was bis dorthin an Bord ist, ist in Ordnung.
 * Erst darueber ist es Ueberbestand, und den schlaegt der Check fuer die
 * Entnahmebox vor. Eine Untergrenze unter dem Soll gibt es bewusst nicht —
 * sie aenderte die Nachfuellung, und danach hat niemand gefragt.
 */

/** Ab wann es zu viel ist. Ohne Bereich ist das Soll selbst die Grenze. */
export function obergrenze(soll: number, sollMax: number | null | undefined): number {
  return sollMax != null && sollMax > soll ? sollMax : soll;
}

/** Was ueber der Obergrenze liegt, nie negativ. */
export function ueberschuss(ist: number, soll: number, sollMax: number | null | undefined): number {
  return Math.max(0, ist - obergrenze(soll, sollMax));
}

/**
 * Grob zu viel gezaehlt — IDA-443. Der Check fragt dann sofort am Zaehlfeld nach
 * („50 Stk.? Das ist viel mehr als erwartet."), ohne das Soll zu nennen.
 *
 * Nur bei GROB falschen Zahlen (Entscheidung 05.12.2026): mehr als doppelt so
 * viel wie die Obergrenze UND mindestens 3 darueber. Das zweite Glied haelt die
 * kleinen Soll still — bei Soll 1 waere schon 3 „mehr als doppelt", und das ist
 * eher echter Ueberbestand als ein Tippfehler. Gemessen an der Obergrenze, nicht
 * am Soll: was bis „OK bis" an Bord ist, ist vorgesehen.
 */
export function auffaelligHoch(ist: number, soll: number, sollMax: number | null | undefined): boolean {
  const grenze = obergrenze(soll, sollMax);
  return ist > 2 * grenze && ist - grenze >= 3;
}

/**
 * Der Wert, der gespeichert wird: `null`, wenn er keinen Bereich aufspannt.
 *
 * ⚠️ „OK BIS" GLEICH ODER UNTER DEM SOLL WIRD `null` UND NICHT ABGELEHNT. Wer
 * das Soll im Editor hochzieht, ueberholt einen gespeicherten Bereich
 * zwangslaeufig; eine Absage machte jede Soll-Aenderung von einem zweiten Feld
 * abhaengig, das gerade gar nicht zu sehen ist. Ein Bereich ohne Raum ueber
 * dem Soll sagt ohnehin dasselbe wie kein Bereich.
 */
export function sollMaxNorm(soll: number, sollMax: number | null | undefined): number | null {
  return sollMax != null && sollMax > soll ? sollMax : null;
}

/** „4" oder „2–4" — so steht das Soll auf Blatt, Liste und Detailseite. */
export function sollText(soll: number, sollMax: number | null | undefined): string {
  const max = sollMaxNorm(soll, sollMax);
  return max === null ? String(soll) : `${soll}–${max}`;
}

/** Mehr nimmt die Verwaltung als Soll und als „OK bis" nicht an. */
export const SOLL_HOECHST = 9999;
