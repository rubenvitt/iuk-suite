/**
 * Tracing in der Suite — der Teil, den Modulcode importiert. Hängt nur an `@opentelemetry/api`
 * (kein SDK, kein Node-Builtin), damit er in jedem Bundle harmlos ist.
 *
 * Ohne gestartete Telemetrie (`core/telemetrie/start.ts`, nur mit `OTEL_EXPORTER_OTLP_ENDPOINT`)
 * liefert die API einen No-op-Tracer: die Helfer unten rufen dann nur ihre Funktion auf.
 * Betriebsdoku: `docs/runbooks/telemetrie.md`.
 *
 * Datenschutz: hier entstehen nur Attribute ohne Personenbezug (Modulname, Tabelle, Operation,
 * Ziel-Host). Was Instrumentierungen und Next selbst anhängen, filtert `datenschutz.ts` vor dem
 * Export.
 */
import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  context,
  trace,
  type Attributes,
  type Span,
} from "@opentelemetry/api";

export const TRACER_NAME = "iuk-suite";

const g = globalThis as typeof globalThis & { __suiteTelemetrieAktiv?: boolean };

/** Ob `starteTelemetrie()` in diesem Prozess einen Exporter gestartet hat. Über `globalThis`,
 * weil Instrumentation und Routen in getrennten Bundles mit je eigenem Modulzustand laufen. */
export function telemetrieAktiv(): boolean {
  return g.__suiteTelemetrieAktiv === true;
}

export function markiereTelemetrieAktiv(): void {
  g.__suiteTelemetrieAktiv = true;
}

function tracer() {
  return trace.getTracer(TRACER_NAME);
}

/** Hält einen Fehler am Span fest: Ereignis `exception` und Status `error`. */
export function vermerkeFehler(span: Span, fehler: unknown): void {
  if (fehler instanceof Error) span.recordException(fehler);
  else span.recordException(String(fehler));
  span.setStatus({ code: SpanStatusCode.ERROR });
}

function istPromise<T>(wert: unknown): wert is Promise<T> {
  return typeof (wert as { then?: unknown } | null)?.then === "function";
}

function inSpan<T>(span: Span, fn: () => T): T {
  const ctx = trace.setSpan(context.active(), span);
  let ergebnis: T;
  try {
    ergebnis = context.with(ctx, fn);
  } catch (fehler) {
    vermerkeFehler(span, fehler);
    span.end();
    throw fehler;
  }
  if (istPromise<unknown>(ergebnis)) {
    return ergebnis.then(
      (wert) => {
        span.end();
        return wert;
      },
      (fehler: unknown) => {
        vermerkeFehler(span, fehler);
        span.end();
        throw fehler;
      },
    ) as T;
  }
  span.end();
  return ergebnis;
}

/**
 * Ein Hintergrundlauf (Takt, Aufräumen, Warteschlange) bekommt je Lauf einen eigenen Root-Span —
 * er kommt nicht über Traefik und hätte sonst keinen Trace. Fehler werden vermerkt und
 * unverändert weitergereicht; das Verhalten des Laufs ändert sich nicht.
 */
export function imHintergrund<T>(name: string, fn: () => T): T {
  const span = tracer().startSpan(
    name,
    { kind: SpanKind.INTERNAL, root: true, attributes: { "suite.lauf": "hintergrund" } },
    ROOT_CONTEXT,
  );
  return inSpan(span, fn);
}

/**
 * Ein ausgehender Aufruf ohne Auto-Instrumentierung (clamd über TCP). Die Bewertung entscheidet,
 * ob das Ergebnis ein Fehler ist — für Protokolle, die Fehler als Rückgabewert liefern.
 */
export function imClientSpan<T>(
  name: string,
  attribute: Attributes,
  fn: () => Promise<T>,
  bewerte?: (ergebnis: T) => { fehler: boolean; attribute?: Attributes },
): Promise<T> {
  const span = tracer().startSpan(name, { kind: SpanKind.CLIENT, attributes: attribute });
  return inSpan(span, async () => {
    const ergebnis = await fn();
    if (bewerte) {
      const urteil = bewerte(ergebnis);
      if (urteil.attribute) span.setAttributes(urteil.attribute);
      if (urteil.fehler) span.setStatus({ code: SpanStatusCode.ERROR });
    }
    return ergebnis;
  });
}

// --- SQLite (better-sqlite3) -----------------------------------------------------------------

/** Was an einer Anweisung gebraucht wird; strukturell, damit hier kein better-sqlite3 hängt. */
interface Anweisung {
  run: (...args: never[]) => unknown;
  get: (...args: never[]) => unknown;
  all: (...args: never[]) => unknown;
}

interface Verbindung {
  prepare: (sql: string) => unknown;
}

const GESPURTE_METHODEN = new Set<PropertyKey>(["run", "get", "all"]);

/** Erstes Schlüsselwort der Anweisung, z. B. `SELECT`. */
export function sqlOperation(sql: string): string {
  const treffer = /^\s*([a-z]+)/i.exec(sql);
  return treffer ? treffer[1].toUpperCase() : "SQL";
}

/** Erste Tabelle nach FROM/INTO/UPDATE/JOIN — nur der Bezeichner, nie Werte. */
export function sqlTabelle(sql: string): string | undefined {
  const treffer = /\b(?:from|into|update|join)\s+["`[]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql);
  return treffer?.[1];
}

function umhuelleAnweisung<S extends object>(anweisung: S, sql: string, namensraum: string): S {
  const operation = sqlOperation(sql);
  const tabelle = sqlTabelle(sql);
  const spanName = tabelle ? `${operation} ${namensraum}.${tabelle}` : `${operation} ${namensraum}`;
  // Bewusst KEIN `db.query.text`: auch parametrisierte Anweisungen können über `sql.raw`
  // Literale tragen, und die Daten sind Mitgliederdaten.
  const attribute: Attributes = {
    "db.system.name": "sqlite",
    "db.namespace": namensraum,
    "db.operation.name": operation,
    ...(tabelle ? { "db.collection.name": tabelle } : {}),
  };

  const stellvertreter: S = new Proxy(anweisung, {
    get(ziel, schluessel) {
      const wert: unknown = Reflect.get(ziel, schluessel, ziel);
      if (typeof wert !== "function") return wert;
      const methode = wert as (...args: unknown[]) => unknown;
      if (GESPURTE_METHODEN.has(schluessel)) {
        return (...args: unknown[]) => {
          const eltern = trace.getActiveSpan();
          // Nur innerhalb eines laufenden Traces (Anfrage, Hintergrundlauf): Migrationen beim
          // Boot und lose Zugriffe würden sonst je Anweisung einen eigenen Trace erzeugen.
          if (!eltern?.isRecording()) return methode.apply(ziel, args);
          const span = tracer().startSpan(spanName, { kind: SpanKind.CLIENT, attributes: attribute });
          return inSpan(span, () => methode.apply(ziel, args));
        };
      }
      // `raw()`, `pluck()`, `bind()` … geben die Anweisung selbst zurück: dann den Stellvertreter,
      // sonst fiele die Spur nach dem ersten Verketten heraus.
      return (...args: unknown[]) => {
        const r = methode.apply(ziel, args);
        return r === ziel ? stellvertreter : r;
      };
    },
  });
  return stellvertreter;
}

/**
 * Hängt Spans an jede `run`/`get`/`all` einer Verbindung — die zentrale Stelle ist
 * `openModuleDatabase` (`core/db`). Ohne aktive Telemetrie bleibt die Verbindung unberührt.
 */
export function spureDatenbank<V extends Verbindung>(verbindung: V, namensraum: string): V {
  if (!telemetrieAktiv()) return verbindung;
  const prepare = verbindung.prepare.bind(verbindung);
  verbindung.prepare = ((sql: string) => {
    const anweisung = prepare(sql) as Anweisung;
    return umhuelleAnweisung(anweisung, sql, namensraum);
  }) as V["prepare"];
  return verbindung;
}
