import s from "./DemoBand.module.css";

/**
 * Läuft diese Instanz als Übungsinstanz für einen Dienstabend?
 * Gelesen zur Laufzeit je Aufruf, nicht hinter `NODE_ENV` (Falle 21, `CLAUDE.md`).
 */
export function istDemo(env: Record<string, string | undefined> = process.env): boolean {
  return env.SUITE_DEMO === "1";
}

/** Das durchgehende Band der Übungsinstanz. Server Component, kein antd (Falle 1). */
export function DemoBand(): React.ReactNode {
  return <div className={s.band} role="status">Dienstabend: Hier wird nur zur Übung gebucht.</div>;
}
