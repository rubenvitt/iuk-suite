/** Ergebnis einer Server Action: Erfolg mit Daten oder eine Meldung für die Person. */
export type ActionErgebnis<T> = { ok: true; daten: T } | { ok: false; fehler: string };
