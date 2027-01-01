/** Ergebnis einer Server Action: Erfolg mit Daten oder eine Meldung für die Person. */
export type ActionErgebnis<T> = { ok: true; daten: T } | { ok: false; fehler: string; feldFehler?: Record<string, string> };

/** Ergebnis einer öffentlichen Abgabe: wie `ActionErgebnis`, bei Prüffehlern mit Meldung je Frage. */
export type AbgabeErgebnis = { ok: true; daten: null } | { ok: false; fehler: string; felder?: Record<string, string> };
