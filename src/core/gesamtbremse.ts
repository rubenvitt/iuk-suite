import { RateLimiter } from "./ratelimit";

/**
 * EIN GESAMTBUDGET, DAS NIEMAND FÜR ALLE LEEREN KANN (IDA-514, CWE-410; `wartung` und `fahrzeuge`). Ein Topf nimmt
 * `max` Einsendungen je Fenster an. Ist er leer, werden nicht alle abgewiesen: jeder `anteilKey` (ein Gerät, ein
 * Fahrzeug) hat noch `anteil` Einsendungen je Fenster frei, mitgezählt, was er schon hatte. Wer den Topf leert,
 * verkleinert den anderen das Budget, schließt aber nichts, das er nicht selbst einzeln leert.
 *
 * `anteilKey` darf deshalb nie frei wählbar sein, sonst wäre der Topf wirkungslos: erst nachschlagen, dann fragen.
 * Gebucht wird erst, wenn eine Einsendung angenommen ist, und im selben Takt wie die Frage davor (kein `await`
 * dazwischen). Prozessspeicher wie `RateLimiter`: eine Notbremse, nach einem Neustart leer.
 */
export class Gesamtbremse {
  private readonly toepfe: RateLimiter;
  private readonly anteile: RateLimiter;

  constructor(opts: { windowMs: number; max: number; anteil: number; now?: () => number }) {
    this.toepfe = new RateLimiter({ windowMs: opts.windowMs, max: opts.max, now: opts.now });
    this.anteile = new RateLimiter({ windowMs: opts.windowMs, max: opts.anteil, now: opts.now });
  }

  istGesperrt(topf: string, anteilKey: string): boolean {
    return this.toepfe.istGesperrt(topf) && this.anteile.istGesperrt(anteilKey);
  }

  /** Bucht eine angenommene Einsendung; vorher `istGesperrt` fragen. */
  buche(topf: string, anteilKey: string): void {
    this.toepfe.check(topf);
    this.anteile.check(anteilKey);
  }
}
