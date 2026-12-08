/**
 * Einstieg aus `src/instrumentation.ts` (dynamischer Import, Node-Runtime): JSON-Log und Tracing,
 * jeweils nur, wenn die Umgebung es verlangt (`SUITE_LOG_FORMAT=json`,
 * `OTEL_EXPORTER_OTLP_ENDPOINT`). Steht VOR allen anderen Boot-Schritten, damit deren Logzeilen
 * schon das gewählte Format haben und ihre Datenbankzugriffe gespurt werden können.
 *
 * Wirft nie: Beobachtung ist Beiwerk. Scheitert der Start, läuft die Suite ohne Traces weiter und
 * sagt es einmal im Log.
 */
import { starteJsonLog } from "./log";
import { dienstname, starteTelemetrie } from "./start";

export function starteBeobachtung(env: Readonly<Record<string, string | undefined>> = process.env): void {
  try {
    starteJsonLog(env);
  } catch (fehler) {
    console.error("[telemetrie] JSON-Log nicht eingeschaltet:", fehler);
  }
  try {
    if (starteTelemetrie(env)) {
      console.info(`[telemetrie] Tracing an, Dienst ${dienstname(env)}`);
    }
  } catch (fehler) {
    console.error("[telemetrie] Tracing nicht gestartet, die Suite läuft ohne:", fehler);
  }
}
