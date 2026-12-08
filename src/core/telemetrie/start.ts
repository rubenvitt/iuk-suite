/**
 * OpenTelemetry-Start der Suite (nur Node-Runtime; `src/instrumentation.ts` importiert diese
 * Datei dynamisch hinter dem Runtime-Guard, wie den Bootstrap).
 *
 * NUR MIT `OTEL_EXPORTER_OTLP_ENDPOINT`: ohne die Variable startet nichts — kein Provider, kein
 * Exporter, keine Instrumentierung —, und die Suite verhält sich wie vorher (lokal, Tests, CI,
 * Demo). `OTEL_SDK_DISABLED=true` schaltet auch mit Endpunkt ab.
 *
 * Was entsteht:
 * - Next erzeugt selbst den Server-Span je Anfrage (`GET /m/…/[id]`) und übernimmt dafür den
 *   eingehenden `traceparent` über den globalen Propagator (hier: nur W3C TraceContext, keine
 *   Baggage von außen). 5xx setzt Next selbst auf Status `error`.
 * - Ausgehend: `fetch` (undici) und `node:http(s)` mit weitergereichtem `traceparent`; clamd und
 *   SQLite über `core/telemetrie/spur.ts`.
 * - Export: OTLP HTTP/protobuf, gebündelt, beim Herunterfahren geleert; jeder Span läuft vorher
 *   durch den Datenschutzfilter (`datenschutz.ts`).
 *
 * Betriebsdoku: `docs/runbooks/telemetrie.md`.
 */
import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  TracerProvider,
} from "@opentelemetry/sdk-trace";

import { DatenschutzExporter } from "./datenschutz";
import { markiereTelemetrieAktiv, telemetrieAktiv } from "./spur";

export const STANDARD_DIENSTNAME = "iuk-suite";

type Umgebung = Readonly<Record<string, string | undefined>>;

/** Ob die Umgebung einen Export verlangt. Reine Funktion, damit der Test sie ohne SDK prüft. */
export function telemetrieGewuenscht(env: Umgebung): boolean {
  if ((env.OTEL_SDK_DISABLED ?? "").trim().toLowerCase() === "true") return false;
  return (env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "").trim() !== "";
}

export function dienstname(env: Umgebung): string {
  const name = (env.OTEL_SERVICE_NAME ?? "").trim();
  return name === "" ? STANDARD_DIENSTNAME : name;
}

/**
 * Startet Tracing, wenn die Umgebung es verlangt. Liefert, ob gestartet wurde. Idempotent (HMR
 * ruft `register()` mehrfach).
 */
export function starteTelemetrie(env: Umgebung = process.env): boolean {
  if (!telemetrieGewuenscht(env)) return false;
  if (telemetrieAktiv()) return true;

  // Nexts eigener fetch-Span trüge die volle URL im Namen und reichte keinen `traceparent`
  // weiter; die undici-Instrumentierung darunter tut beides richtig. Ohne diese Zeile gäbe es
  // jeden Abruf doppelt. Nur setzen, wenn der Betrieb es nicht selbst entschieden hat.
  if (process.env.NEXT_OTEL_FETCH_DISABLED === undefined) process.env.NEXT_OTEL_FETCH_DISABLED = "1";

  const ctxManager = new AsyncLocalStorageContextManager();
  ctxManager.enable();
  context.setGlobalContextManager(ctxManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      "service.name": dienstname(env),
      ...(env.SUITE_VERSION ? { "service.version": env.SUITE_VERSION } : {}),
    }),
    sampler: new ParentBasedSampler({ root: new AlwaysOnSampler() }),
    spanProcessors: [
      // Der Exporter liest `OTEL_EXPORTER_OTLP_ENDPOINT` selbst und hängt `/v1/traces` an.
      new BatchSpanProcessor({ exporter: new DatenschutzExporter(new OTLPTraceExporter()) }),
    ],
  });
  trace.setGlobalTracerProvider(provider);

  registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      // Eingehend NICHT: den Server-Span erzeugt Next selbst (mit Route); ein zweiter hier
      // trüge Client-IP und rohen Pfad.
      new HttpInstrumentation({
        disableIncomingRequestInstrumentation: true,
        requireParentforOutgoingSpans: true,
      }),
      new UndiciInstrumentation({ requireParentforSpans: true }),
    ],
  });

  markiereTelemetrieAktiv();

  // Beim Herunterfahren leeren. Next beendet den Prozess selbst (SIGTERM → Server schließen →
  // `process.exit`); dieser Zuhörer läuft daneben und schickt die letzte Ladung, solange Next
  // noch offene Anfragen abarbeitet. Er beendet nichts selbst.
  const leeren = () => {
    provider.shutdown().catch(() => undefined);
  };
  process.once("SIGTERM", leeren);
  process.once("SIGINT", leeren);
  process.once("beforeExit", leeren);
  return true;
}
