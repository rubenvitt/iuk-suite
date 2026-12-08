import { SpanKind, context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { bereinigeAttribute, bereinigeName } from "./datenschutz";
import { logZeile } from "./log";
import { dienstname, starteTelemetrie, telemetrieGewuenscht } from "./start";
import {
  imHintergrund,
  markiereTelemetrieAktiv,
  spureDatenbank,
  sqlOperation,
  sqlTabelle,
  telemetrieAktiv,
} from "./spur";

const g = globalThis as typeof globalThis & { __suiteTelemetrieAktiv?: boolean };

describe("ohne OTEL_EXPORTER_OTLP_ENDPOINT startet nichts", () => {
  it("verlangt den Endpunkt und achtet auf OTEL_SDK_DISABLED", () => {
    expect(telemetrieGewuenscht({})).toBe(false);
    expect(telemetrieGewuenscht({ OTEL_EXPORTER_OTLP_ENDPOINT: "  " })).toBe(false);
    expect(telemetrieGewuenscht({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel:4318" })).toBe(true);
    expect(
      telemetrieGewuenscht({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel:4318", OTEL_SDK_DISABLED: "true" }),
    ).toBe(false);
  });

  it("ist ein No-op: kein Provider, keine Markierung, keine Spans", () => {
    expect(starteTelemetrie({})).toBe(false);
    expect(telemetrieAktiv()).toBe(false);
    expect(process.env.NEXT_OTEL_FETCH_DISABLED).toBeUndefined();
    const span = trace.getTracer("probe").startSpan("x");
    expect(span.isRecording()).toBe(false);
    span.end();
  });

  it("lässt die Datenbankverbindung unberührt", () => {
    const db = new Database(":memory:");
    const prepare = db.prepare;
    expect(spureDatenbank(db, "probe")).toBe(db);
    expect(db.prepare).toBe(prepare);
    db.close();
  });

  it("nimmt iuk-suite als Standard-Dienstnamen", () => {
    expect(dienstname({})).toBe("iuk-suite");
    expect(dienstname({ OTEL_SERVICE_NAME: "iuk-suite-demo" })).toBe("iuk-suite-demo");
  });
});

describe("Datenschutzfilter", () => {
  it("ersetzt am Server-Span den Pfad durch die Route und wirft Query und Client-IP weg", () => {
    const sauber = bereinigeAttribute(
      {
        "http.target": "/m/feedback/beamer/geheim123?von=max@example.org",
        "http.route": "/m/feedback/beamer/[secret]",
        "client.address": "203.0.113.7",
        "http.client_ip": "203.0.113.7",
        "url.query": "id=42",
        "http.request.header.cf_connecting_ip": ["203.0.113.7"],
        "user_agent.original": "Mozilla",
        "http.status_code": 200,
      },
      SpanKind.SERVER,
    );
    expect(sauber).toEqual({
      "http.target": "/m/feedback/beamer/[secret]",
      "http.route": "/m/feedback/beamer/[secret]",
      "http.status_code": 200,
    });
  });

  it("lässt den Pfad ohne Route ganz weg (Proxy-Durchlauf, 404)", () => {
    expect(
      bereinigeAttribute({ "http.target": "/m/feedback/beamer/geheim123?mitglied=17", "http.method": "GET" }, SpanKind.SERVER),
    ).toEqual({ "http.method": "GET" });
  });

  it("lässt bei Client-Spans von der Ziel-URL nur den Ursprung", () => {
    const sauber = bereinigeAttribute(
      {
        "url.full": "https://nutzer:pw@ntfy.example:8443/geheimes-thema?x=1",
        "http.url": "https://ntfy.example/geheimes-thema",
        "url.path": "/geheimes-thema",
        "server.address": "ntfy.example",
      },
      SpanKind.CLIENT,
    );
    expect(sauber).toEqual({
      "url.full": "https://ntfy.example:8443",
      "http.url": "https://ntfy.example",
      "server.address": "ntfy.example",
    });
    expect(bereinigeName("fetch POST https://ntfy.example/geheimes-thema?x=1", SpanKind.CLIENT)).toBe(
      "fetch POST https://ntfy.example",
    );
    expect(bereinigeName("GET /m/x?id=1", SpanKind.SERVER)).toBe("GET /m/x");
  });
});

describe("SQL-Kennzeichen", () => {
  it("liest Operation und Tabelle, nie Werte", () => {
    expect(sqlOperation(' select "id" from "geraete" where "name" = ?')).toBe("SELECT");
    expect(sqlTabelle('select "id" from "geraete" where "name" = ?')).toBe("geraete");
    expect(sqlTabelle('insert into "personen" ("name") values (?)')).toBe("personen");
    expect(sqlTabelle("update geraete set name = ?")).toBe("geraete");
    expect(sqlTabelle("BEGIN")).toBeUndefined();
  });
});

describe("mit aktiver Telemetrie", () => {
  // Je Fall frisch: `provider.shutdown()` legt den Exporter still.
  let exporter: InMemorySpanExporter;
  let provider: TracerProvider;
  let ctx: AsyncLocalStorageContextManager;

  beforeEach(() => {
    ctx = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(ctx);
    exporter = new InMemorySpanExporter();
    provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
    trace.setGlobalTracerProvider(provider);
    markiereTelemetrieAktiv();
  });

  afterEach(async () => {
    await provider.shutdown();
    trace.disable();
    context.disable();
    delete g.__suiteTelemetrieAktiv;
  });

  const geraete = sqliteTable("geraete", { id: integer("id").primaryKey(), name: text("name").notNull() });

  it("spurt Anweisungen nur innerhalb eines Laufs, auch über drizzle und verkettete Anweisungen", () => {
    const roh = spureDatenbank(new Database(":memory:"), "probe");
    const db = drizzle(roh);
    db.run(sql`create table geraete (id integer primary key, name text not null)`);
    expect(exporter.getFinishedSpans()).toHaveLength(0);

    const zeilen = imHintergrund("probe lauf", () => {
      db.insert(geraete).values({ name: "Funkgerät 1" }).run();
      // `.raw()` verkettet über die Anweisung selbst
      return db.select().from(geraete).all();
    });
    expect(zeilen).toEqual([{ id: 1, name: "Funkgerät 1" }]);

    const spans = exporter.getFinishedSpans();
    const namen = spans.map((s) => s.name);
    expect(namen).toEqual(["INSERT probe.geraete", "SELECT probe.geraete", "probe lauf"]);
    const lauf = spans[2];
    expect(lauf.parentSpanContext).toBeUndefined();
    for (const s of spans.slice(0, 2)) {
      expect(s.parentSpanContext?.spanId).toBe(lauf.spanContext().spanId);
      expect(s.attributes["db.system.name"]).toBe("sqlite");
      expect(JSON.stringify(s.attributes)).not.toContain("Funkgerät");
    }
    roh.close();
  });

  it("vermerkt einen Fehler als exception-Ereignis und Status error", () => {
    expect(() =>
      imHintergrund("probe fehler", () => {
        throw new Error("kaputt");
      }),
    ).toThrow("kaputt");
    const [span] = exporter.getFinishedSpans();
    expect(span.status.code).toBe(2);
    expect(span.events.map((e) => e.name)).toEqual(["exception"]);
  });

  it("schreibt trace_id und span_id in die JSON-Logzeile", () => {
    const zeile = imHintergrund("probe log", () => logZeile("info", ["hallo %s", "welt"]));
    const json = JSON.parse(zeile) as Record<string, string>;
    expect(json.msg).toBe("hallo welt");
    expect(json.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(json.span_id).toMatch(/^[0-9a-f]{16}$/);
    expect(zeile).toContain(`"trace_id":"${json.trace_id}"`);
    expect(JSON.parse(logZeile("warn", ["ohne"]))).not.toHaveProperty("trace_id");
  });
});
