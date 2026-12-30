/**
 * DER ALARM ZUR STUNDENSPERRE (IDA-512). Ist das Stundenbudget der Fehlversuche verbraucht, probiert
 * sehr wahrscheinlich jemand Codes durch; ohne Alarm sähe das niemand. `gateSchranke.ts` meldet hier,
 * `faelligkeiten.ts` gibt die Meldung als Sofort-Push an die Lagerbuch-Verwaltung weiter.
 *
 * AUF `globalThis`: Next bündelt die Einlöse-Wege und den Push-Takt getrennt (Vorbild
 * `core/auth/refresh.ts`), eine Modulvariable sähe der Takt nie. Ein Neustart vergisst einen noch nicht
 * verschickten Alarm; die Zeile im Log bleibt.
 *
 * Kein Code, keine Adresse, kein Name: beides landet auf fremden Sperrbildschirmen bzw. im Log.
 */
type Zustand = { offen: { id: string; am: number } | null; zuletzt: number };

const SCHLUESSEL = Symbol.for("iuk.lagerbuch.gateAlarm");
type Mit = typeof globalThis & { [SCHLUESSEL]?: Zustand };
const zustand: Zustand = ((globalThis as Mit)[SCHLUESSEL] ??= { offen: null, zuletzt: -Infinity });

/** Höchstens ein Push je 12 Stunden: eine laufende Probe soll nicht stündlich auf jedem Telefon stehen. */
export const ALARM_ABSTAND_MS = 12 * 60 * 60_000;

export function meldeStundensperre(jetzt: number): void {
  console.error("[lagerbuch] Zugangscodes: Stundengrenze der Fehlversuche erreicht, kurze Codes sind eine Stunde gesperrt.");
  if (jetzt - zustand.zuletzt < ALARM_ABSTAND_MS) return;
  zustand.zuletzt = jetzt;
  zustand.offen = { id: `gate-sperre:${jetzt}`, am: jetzt };
}

/** Der noch nicht verschickte Alarm, sofern er nicht älter als `seit` ist. */
export function offenerGateAlarm(seit: Date): { id: string } | null {
  return zustand.offen && zustand.offen.am >= seit.getTime() ? { id: zustand.offen.id } : null;
}

export function vermerkeGateAlarm(ids: readonly string[]): void {
  if (zustand.offen && ids.includes(zustand.offen.id)) zustand.offen = null;
}

/** Nur für Tests: der Zustand überlebt `vi.resetModules()`. */
export function _gateAlarmZuruecksetzen(): void {
  zustand.offen = null;
  zustand.zuletzt = -Infinity;
}
