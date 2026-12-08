/**
 * Datenschutzfilter vor dem Export. Die Suite verarbeitet Mitgliederdaten des DRK; ein Trace darf
 * weder Namen noch E-Mails, IDs aus Query-Strings, Tokens oder die Client-IP tragen.
 *
 * Next und die Auto-Instrumentierungen hängen Attribute an, die wir nicht selbst setzen
 * (`http.target` mit Query, `url.full` mit Pfad zu einem ntfy-Thema …). Statt jede Quelle
 * einzeln zu zähmen, läuft JEDER Span vor dem Export durch `bereinigeSpan`:
 *
 * - Server-Spans: `http.target` wird zur Route (`http.route`, z. B. `/m/feedback/beamer/[secret]`),
 *   ohne Route fällt es weg. Pfade können Geheimnisse tragen (Beamer-Links), Routen nicht.
 * - Client-Spans (fetch, http, clamd): von der Ziel-URL bleibt nur Schema, Host und Port. Ein Pfad
 *   wie das ntfy-Thema IST ein Zugangsgeheimnis.
 * - Weg: Query (`url.query`), Header-Attribute, Client-IP und User-Agent.
 * - Span-Namen verlieren einen Query-String und bei Client-Spans den Pfad.
 */
import { SpanKind, type Attributes } from "@opentelemetry/api";
import type { ExportResult } from "@opentelemetry/core";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace";

/** Attribute, die nie exportiert werden. */
const VERBOTEN = new Set([
  "url.query",
  "client.address",
  "client.port",
  "http.client_ip",
  "net.sock.peer.addr",
  "net.sock.peer.port",
  "user_agent.original",
  "http.user_agent",
  "enduser.id",
  "enduser.role",
  "enduser.scope",
]);

const VERBOTENE_PRAEFIXE = ["http.request.header.", "http.response.header.", "enduser."];

/** Attribute mit einer Adresse, die gekürzt werden. */
const URL_ATTRIBUTE = new Set(["http.url", "url.full", "http.target", "url.path", "next.url"]);

function ohneQuery(wert: string): string {
  const i = wert.search(/[?#]/);
  return i < 0 ? wert : wert.slice(0, i);
}

/** Schema, Host und Port einer absoluten URL; alles andere (Pfad, Query, Zugangsdaten) fällt weg. */
export function nurUrsprung(wert: string): string {
  try {
    const url = new URL(wert);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

function istVerboten(schluessel: string): boolean {
  return VERBOTEN.has(schluessel) || VERBOTENE_PRAEFIXE.some((p) => schluessel.startsWith(p));
}

export function bereinigeAttribute(attribute: Attributes, art: SpanKind): Attributes {
  const route = typeof attribute["http.route"] === "string" ? attribute["http.route"] : undefined;
  const sauber: Attributes = {};
  for (const [schluessel, wert] of Object.entries(attribute)) {
    if (istVerboten(schluessel)) continue;
    if (URL_ATTRIBUTE.has(schluessel) && typeof wert === "string") {
      if (art === SpanKind.CLIENT) {
        // Client: nur der Ursprung. Relative Pfade (`url.path`, `http.target`) ganz weg.
        const ursprung = nurUrsprung(wert);
        if (ursprung) sauber[schluessel] = ursprung;
        continue;
      }
      if (schluessel === "http.target" || schluessel === "url.path") {
        // Ohne Route (Nexts Proxy-Durchlauf, 404) fällt der Pfad ganz weg: er kann selbst das
        // Geheimnis sein. Die Route steht am Render-Span desselben Traces.
        if (route !== undefined) sauber[schluessel] = route;
        continue;
      }
      sauber[schluessel] = ohneQuery(wert);
      continue;
    }
    sauber[schluessel] = wert;
  }
  return sauber;
}

/** Span-Name ohne Query; bei Client-Spans wird jede absolute URL auf ihren Ursprung gekürzt
 * (Nexts fetch-Span heißt `fetch GET https://host/pfad?…`). */
export function bereinigeName(name: string, art: SpanKind): string {
  if (art === SpanKind.CLIENT) {
    return name.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, (url) => nurUrsprung(url) || "");
  }
  return name.replace(/\?\S*/g, "");
}

export function bereinigeSpan(span: ReadableSpan): ReadableSpan {
  return {
    name: bereinigeName(span.name, span.kind),
    kind: span.kind,
    spanContext: () => span.spanContext(),
    parentSpanContext: span.parentSpanContext,
    startTime: span.startTime,
    endTime: span.endTime,
    status: span.status,
    attributes: bereinigeAttribute(span.attributes, span.kind),
    links: span.links,
    events: span.events.map((e) =>
      e.attributes ? { ...e, attributes: bereinigeAttribute(e.attributes, span.kind) } : e,
    ),
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}

/** Exporter-Hülle: bereinigt jeden Span, bevor der eigentliche Exporter ihn sieht. */
export class DatenschutzExporter implements SpanExporter {
  constructor(private readonly innen: SpanExporter) {}

  export(spans: ReadableSpan[], fertig: (ergebnis: ExportResult) => void): void {
    this.innen.export(spans.map(bereinigeSpan), fertig);
  }

  shutdown(): Promise<void> {
    return this.innen.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.innen.forceFlush?.() ?? Promise.resolve();
  }
}
