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

## Fachliche Kennzahlen (Grafana)

Mit `SUITE_METRIKEN_PORT` (in `compose.yaml` fest `9464`) öffnet die Suite einen zweiten Port mit
`GET /metrics` im Prometheus-Textformat (IDA-483, Code `src/app/m/portal/_lib/metriken/`). Traefik
leitet nur den App-Port weiter; dieser Port ist nur aus den Docker-Netzen des Containers erreichbar.
Auf iuk-server holt ihn Alloy (Stack `telemetrie`, Netz `proxy`, Ziel `suite:9464`) jede Minute und
schiebt ihn nach r-server; Dashboards „Suite: …“ in Grafana (`rubenvitt/r-server`, `stacks/grafana/gen/suite.py`).

Alle Zahlen kommen bei jedem Abruf aus den Datenbanken. Zähler (`*_total`) sind Zeilenzahlen, kein
Prozesszustand: ein Neustart setzt nichts zurück, beide Container eines Rollouts liefern dasselbe.

| Kennzahl | Labels |
|---|---|
| `lagerbuch_checks_total` | `einheit`, `einheitenart`, `art` (kurz/voll/verwaltung), `ergebnis` (ohne_befund/mit_befund) |
| `lagerbuch_check_befunde_total` | `einheit`, `einheitenart`, `befund` (fehlbestand, geraet, sauerstoff, plombe, mangel) |
| `lagerbuch_letzter_check_zeitstempel_sekunden` | `einheit`, `einheitenart` |
| `lagerbuch_maengel_gemeldet_total` / `_erledigt_total` / `_offen` | `ort` (gemeldet auch `herkunft`) |
| `lagerbuch_verbrauch_total` | `ort`, `art` (einheit/regal), `artikel` |
| `wartung_geraete` | `art`, `zustand` (ok/mangel/defekt) |
| `wartung_pruefungen_total` | `art`, `pruefart`, `ergebnis` |
| `wartung_einsaetze_total` | `art`, `typ` (einsatz/rueckkehr) |
| `wartung_maengel_gemeldet_total` / `wartung_maengel_offen` | `art`, `fehlt` bzw. `einsatzbereit` |
| `einsatzbereit_faelligkeiten` | `modul`, `art`, `dringlichkeit`, `wo` — die offenen Fristen aus „Was steht an“ |
| `einsatzbereit_metriken_fehler`, `einsatzbereit_metriken_dauer_sekunden` | `quelle` |

„mit_befund“ heißt: nach dem Check fehlt noch etwas, ein Gerät fehlt oder ist defekt (auch ein nicht
bestandener Selbsttest, ein fehlendes BZ-Gerät), eine Sauerstoffflasche liegt unter der Wechselgrenze
oder ist abgelaufen, eine Plombe stand nicht, oder der Check hat einen Mangel gemeldet.

**Nie in einem Label:** Personen, `quelle_id`, Melder, Gerätenamen, Seriennummern, Freitext,
Bemerkungen. Eine neue Kennzahl ist eine Funktion in `<modul>/_lib/metriken.ts` plus ein Eintrag in
`METRIK_QUELLEN`; ihr Test prüft, dass kein Freitext durchkommt.

Prüfen im Container: `wget -qO- http://127.0.0.1:9464/metrics | head`.
