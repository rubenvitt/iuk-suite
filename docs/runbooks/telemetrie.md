# Telemetrie: Traces und JSON-Log

Die Suite kann Traces per OpenTelemetry senden und ihre Logzeilen als JSON schreiben. Beides ist
**aus**, solange die Variablen fehlen: lokal, in Tests, in der CI, in der Demo und bei fremden
Installationen sendet die Suite nichts und loggt Text wie bisher.

Code: `src/core/telemetrie/` (Start aus `src/instrumentation.ts`).

## Variablen

| Variable | Wirkung |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Schaltet Tracing ein. OTLP **HTTP/protobuf**, Basisadresse ohne Pfad (z. B. `http://192.168.122.1:4318`); der Exporter hängt `/v1/traces` an. |
| `OTEL_SERVICE_NAME` | Dienstname in Tempo, Standard `iuk-suite`. |
| `OTEL_SDK_DISABLED=true` | Schaltet Tracing trotz Endpunkt ab. |
| `SUITE_LOG_FORMAT=json` | Jede `console`-Zeile des Prozesses (auch Nexts) wird eine JSON-Zeile `{"time","level","msg","trace_id","span_id"}`. `trace_id`/`span_id` stehen nur innerhalb eines Spans. Grafana verlinkt über `"trace_id":"…"` auf Tempo. |
| `NEXT_OTEL_FETCH_DISABLED` | Setzt die Suite bei aktivem Tracing selbst auf `1` (Nexts fetch-Span entfällt, die undici-Instrumentierung übernimmt). Nur setzen, wer das anders will. |

Die übrigen `OTEL_EXPORTER_OTLP_*`-Variablen (Header, Timeout) liest der Exporter selbst.

## Was gesendet wird

- **Je Anfrage** der Server-Span von Next (`GET /m/…/[id]`, mit `http.route`). Ein eingehender
  `traceparent` (W3C TraceContext) wird Elternteil; Baggage wird nicht übernommen. Sampler:
  ParentBased(AlwaysOn). 5xx und geworfene Fehler setzen Status `error` (mit `exception`-Ereignis).
- **Ausgehend**: `fetch` (ntfy, Pocket ID …) und `node:http(s)` als Client-Spans, mit
  weitergereichtem `traceparent`; clamd als Span `clamd SCAN` mit der Ergebnisart.
- **SQLite**: je `run`/`get`/`all` ein Span `SELECT <modul>.<tabelle>` mit Operation, Modul und
  Tabelle — nur innerhalb einer Anfrage oder eines Hintergrundlaufs.
- **Hintergrundläufe** (Aufräum-Takte, AV-Warteschlange, Audit-Übernahme, Fälligkeiten-Push)
  bekommen je Lauf einen eigenen Root-Span.
- Export gebündelt; beim Herunterfahren (SIGTERM) wird der Rest geleert, solange Next noch offene
  Anfragen abarbeitet (bestmöglich, nicht garantiert).

## Was nie gesendet wird

Mitgliederdaten. Vor dem Export läuft jeder Span durch einen Filter
(`src/core/telemetrie/datenschutz.ts`):

- kein SQL-Text und keine Parameter, nur Operation und Tabelle;
- keine Query-Strings und keine konkreten Pfade: am Server-Span steht nur die Route, ohne Route
  (Proxy-Durchlauf, 404) gar kein Pfad (Pfade können Geheimnisse tragen, etwa Beamer-Links);
- von ausgehenden URLs nur Schema, Host und Port (ein ntfy-Thema ist ein Zugangsgeheimnis);
- keine Client-IP (auch nicht `CF-Connecting-IP`), keine Header, kein User-Agent, keine Bodies.

Fehlermeldungen in `exception`-Ereignissen bleiben stehen; sie stammen aus dem Code, nicht aus
Eingaben. Wer eine Fehlermeldung mit Personendaten baut, schreibt sie auch ins Log.

## Prüfen

Im Container: `OTEL_EXPORTER_OTLP_ENDPOINT` gesetzt, dann steht beim Start
`[telemetrie] Tracing an, Dienst iuk-suite` im Log. In Grafana → Explore → Tempo nach
`service.name = iuk-suite` suchen.
