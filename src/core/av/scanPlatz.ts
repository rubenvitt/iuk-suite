/**
 * WIE VIELE UPLOADS GLEICHZEITIG BEIM VIRENSCANNER LIEGEN (IDA-508, CWE-770). Alle Module teilen sich einen clamd; ohne
 * Grenze ließen viele langsame Prüfungen auf einmal jeden Upload der Suite in die Zeitgrenze laufen. Höchstens
 * `SCAN_PARALLEL` laufen, `SCAN_WARTEND_MAX` warten der Reihe nach, der Rest wird sofort abgewiesen.
 *
 * Der Stand liegt auf `globalThis`: Next bündelt je Route Handler, eine Modulvariable gälte nur für einen davon.
 */
export const SCAN_PARALLEL = 4;
export const SCAN_WARTEND_MAX = 20;
/** Länger wartet niemand auf einen Platz: der Scan danach braucht den Rest der Zeit, die Cloudflare lässt. */
export const SCAN_WARTEN_MAX_MS = 30_000;

interface Stand { laufend: number; wartend: (() => void)[] }
const SCHLUESSEL = Symbol.for("iuk.core.av.scanPlatz");
const stand = (): Stand => ((globalThis as typeof globalThis & { [SCHLUESSEL]?: Stand })[SCHLUESSEL] ??= { laufend: 0, wartend: [] });

/** `false`: Schlange voll oder zu lange gewartet. Bei `true` MUSS `gibScanPlatzFrei` folgen. */
export async function nimmScanPlatz(wartenMaxMs: number): Promise<boolean> {
  const s = stand();
  if (s.laufend < SCAN_PARALLEL) {
    s.laufend++;
    return true;
  }
  if (s.wartend.length >= SCAN_WARTEND_MAX) return false;
  return new Promise<boolean>((fertig) => {
    const dran = () => { clearTimeout(uhr); fertig(true); };
    const uhr = setTimeout(() => {
      s.wartend.splice(s.wartend.indexOf(dran), 1);
      fertig(false);
    }, wartenMaxMs);
    s.wartend.push(dran);
  });
}

/** Gibt den Platz direkt an den nächsten Wartenden weiter; `laufend` sinkt nur, wenn keiner wartet. */
export function gibScanPlatzFrei(): void {
  const s = stand();
  const naechster = s.wartend.shift();
  if (naechster) naechster();
  else s.laufend--;
}
