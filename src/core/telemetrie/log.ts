/**
 * JSON-Logzeilen mit `trace_id`/`span_id` — eingeschaltet mit `SUITE_LOG_FORMAT=json`.
 *
 * Warum ein Schalter und kein Standard: die Suite loggt seit jeher Text über `console.*`, und
 * Next selbst tut es auch. Ein stiller Formatwechsel träfe jeden, der heute in `docker logs`
 * liest oder grept. Der Betrieb mit Loki schaltet ihn ein; dann wird JEDE `console`-Zeile des
 * Prozesses (auch Nexts) eine JSON-Zeile:
 *
 *   {"time":"…","level":"error","msg":"…","trace_id":"<32 hex>","span_id":"<16 hex>"}
 *
 * `trace_id`/`span_id` stehen nur da, wo ein Span aktiv ist (Anfrage, Hintergrundlauf). Grafana
 * verlinkt über das Feld `trace_id` auf Tempo.
 */
import { trace } from "@opentelemetry/api";
import { formatWithOptions } from "node:util";

type Stufe = "debug" | "info" | "warn" | "error";

const METHODEN: ReadonlyArray<readonly [keyof Console & ("log" | "info" | "warn" | "error" | "debug"), Stufe]> = [
  ["debug", "debug"],
  ["log", "info"],
  ["info", "info"],
  ["warn", "warn"],
  ["error", "error"],
];

const g = globalThis as typeof globalThis & { __suiteJsonLog?: boolean };

export function jsonLogGewuenscht(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env.SUITE_LOG_FORMAT ?? "").trim().toLowerCase() === "json";
}

/** Eine Logzeile als JSON (ohne Zeilenende). Exportiert für den Test. */
export function logZeile(stufe: Stufe, args: unknown[], jetzt: Date = new Date()): string {
  const zeile: Record<string, string> = {
    time: jetzt.toISOString(),
    level: stufe,
    msg: formatWithOptions({ colors: false }, ...args),
  };
  const kontext = trace.getActiveSpan()?.spanContext();
  if (kontext && kontext.traceId !== "00000000000000000000000000000000") {
    zeile.trace_id = kontext.traceId;
    zeile.span_id = kontext.spanId;
  }
  return JSON.stringify(zeile);
}

/** Stellt `console.*` auf JSON um, wenn die Umgebung es verlangt. Idempotent. */
export function starteJsonLog(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  if (!jsonLogGewuenscht(env)) return false;
  if (g.__suiteJsonLog) return true;
  g.__suiteJsonLog = true;
  for (const [methode, stufe] of METHODEN) {
    const ziel = stufe === "warn" || stufe === "error" ? process.stderr : process.stdout;
    console[methode] = (...args: unknown[]) => {
      ziel.write(logZeile(stufe, args) + "\n");
    };
  }
  return true;
}
