# Bereitstand

**Werkzeuge der Bereitschaft: ein Login, ein Container, über zwanzig Apps.**

[![CI](https://github.com/rubenvitt/iuk-suite/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rubenvitt/iuk-suite/actions/workflows/ci.yml)
[![Lizenz: CC BY-NC-SA 4.0](https://img.shields.io/badge/Lizenz-CC%20BY--NC--SA%204.0-lightgrey.svg)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black)
![Ant Design 6](https://img.shields.io/badge/Ant%20Design-6-1677ff)

Bereitstand bündelt, was eine ehrenamtliche Einheit im Alltag und im Einsatz braucht: Material,
Fahrzeuge, Geräte, Einsatztagebuch, Schichtpläne, Funk, Wiki und mehr. Jede App läuft unter
ihrer eigenen Domain, alle teilen sich **einen** Next.js-Prozess, **eine** Anmeldung über
Pocket ID und **eine** Oberfläche. Vieles geht auch ohne Konto: per QR-Code am Gerät, per
Helfer-Code am Telefon oder per geheimem Link.

Website: [bereitstand.de](https://bereitstand.de) · Quellcode offen, nicht kommerziell
([Lizenz](#lizenz))

---

- [Apps](#apps)
- [Schnellstart](#schnellstart)
- [Architektur](#architektur)
- [Tests](#tests)
- [Betrieb](#betrieb)
- [Ein neues Modul](#ein-neues-modul)
- [Mitarbeiten](#mitarbeiten)
- [Dokumentation](#dokumentation)
- [Lizenz](#lizenz)

## Apps

Ohne Konto heißt: ein Teil der App ist per Code, QR-Code oder geheimem Link erreichbar. Die
Verwaltung braucht immer eine Anmeldung und die passende Gruppe.

### Einsatz

| App | Modul | Was sie tut | Ohne Konto |
| --- | --- | --- | :---: |
| Einsatztagebuch | `einsatzbuch` | Einsatzdokumentation mit verschlüsseltem Export; dazu eine Desktop-App (Tauri, `apps/einsatzbuch`) | – |
| Kommunikationspläne | `kommplan` | Funk- und Kommunikationspläne mit taktischen Zeichen | Lesen per Link |
| Lagemonitor | `lagemonitor` | Verwaltung des Lagemonitors im Führungsfahrzeug | Gerät per Schlüssel |
| Funkgeräte | `radio` | Ausleihe per QR-Code, Bestand, Softwarestände | Ausleihe |
| Drohnentraining | `uav` | Trainingsbegleiter für Drohnenpiloten | Dauer-Code |
| Unterkunftsrechner | `unterkunft` | Rechnet Unterkunft und Zelte für Betroffene, nur im Browser | – |

### Material, Fahrzeuge, Geräte

| App | Modul | Was sie tut | Ohne Konto |
| --- | --- | --- | :---: |
| Lagerbuch | `lagerbuch` | Material: Artikel, Buchungen, Fahrzeug-Check, Inventur, Mängel | Helfer-Code |
| Verpflegungslager | `verpflegung` | Lebensmittel mit tagesgenauem MHD | Helfer-Code |
| Gerätewartung | `wartung` | Prüf- und Wartungsfristen, Mängel, Unterlagen | Mangel per QR-Code |
| Fahrzeuge | `fahrzeuge` | Fahrzeuge als gemeinsame Stammdaten, Akte und Fälligkeiten | – |

### Menschen und Planung

| App | Modul | Was sie tut | Ohne Konto |
| --- | --- | --- | :---: |
| Helfer | `helfer` | Importierte Helferliste, bereitgestellt fürs Einsatztagebuch | – |
| Schichtplanung | `schichtplan` | Schichten für Veranstaltungen und große Lagen | – |
| Veranstaltungen | `veranstaltungen` | Sanitätsdienste, Betreuungen, Übungen | – |
| Aufgaben | `aufgaben` | Aufgabenverteilung und Zeitplanung mit Bildnachweis | – |
| Gemeinschaft | `gemeinschaft` | Events, Projekte, Aufgaben und Vermietung der Bar | Anfrage, Mitglieds-Link |
| Abstimmen | `abstimmen` | Geheime Wahlen und Umfragen, mit Beamer-Ansicht | Stimmzettel |
| Dienstabend | `feedback` | Rückmeldung zu Dienstabenden per QR-Code, Kummerkasten „Ehrlich gesagt“ | Teilnahme |

### Grundlagen

| App | Modul | Was sie tut | Ohne Konto |
| --- | --- | --- | :---: |
| Portal | `portal` | Startseite mit allen Apps, Neuigkeiten, Profil, Verwaltung der Suite | – |
| Wiki | `wiki` | Nachschlagewerk mit Bereichen, HTTP-API und MCP | Bereich per Link |
| Dateien | `files` | Freigaben mit Passwort, Ablauf und Limit; Upload-Eingang mit Virenscan | Links |
| QR-Codes | `qr` | QR-Codes erzeugen, auch offline als PWA | ja |
| MCP-Server | `mcp` | Ein Endpunkt für KI-Assistenten, Werkzeuge je Modul, Anmeldung über Pocket ID | – |

`alpha`, `beta`, `gamma` und `kioskdemo` sind Prüfmodule für die E2E-Tests der Architektur.

Die verbindliche Liste mit Shell-Variante, Gruppen und Hosts steht in
[`src/core/registry.ts`](src/core/registry.ts). Wer eine App sehen darf, entscheidet allein diese
Registry.

## Schnellstart

Du brauchst Node 22 oder neuer, pnpm 11 (über `packageManager` festgelegt) und Build-Werkzeuge
für better-sqlite3 (Python 3, make, g++).

```bash
pnpm install
printf 'AUTH_DEV_LOGIN=true\nAUTH_COOKIE_DOMAIN=.localtest.me\nAUTH_SECRET=nur-lokal\n' > .env.local
pnpm seed:lokal   # Demodaten für alle Module, idempotent; nennt Links, Codes und Passwörter
pnpm dev          # http://portal.localtest.me:3000
```

Jede App hat lokal ihren Host nach dem Muster `http://<modul>.localtest.me:3000`
(`*.localtest.me` zeigt per Wildcard-DNS auf `127.0.0.1`).

<details>
<summary><b>Was die drei Zeilen in <code>.env.local</code> tun</b></summary>

- `AUTH_DEV_LOGIN=true` ersetzt Pocket ID durch ein Formular, in das du E-Mail und Gruppen frei
  einträgst. So prüfst du jede Rolle, ohne einen Identitätsanbieter aufzusetzen.
- `AUTH_COOKIE_DOMAIN=.localtest.me` lässt die Sitzung auf allen Modul-Hosts gelten.
- `AUTH_SECRET` braucht `files` zum Entsperren passwortgeschützter Links, und genau so einen legt
  der Seed an.

`.env.example` ist die Vorlage für die **Produktions**-`.env`. Ihre Cookie-Domain verwirft der
Browser auf `localtest.me`; übernimm daraus nur die Zeilen, die eine App lokal braucht.

</details>

<details>
<summary><b>Uploads lokal (Virenscan)</b></summary>

`files` und `aufgaben` schicken jede Datei an ClamAV und sperren sie ohne Befund (fail-closed).
Lokal übernimmt ein Fake-Scanner:

```bash
pnpm dev:av       # in einem zweiten Terminal: Fake-clamd auf 127.0.0.1:3310
```

Dazu in `.env.local`:

```bash
AUFGABEN_AV_HOST=127.0.0.1
# files: die zwei Hosts (Verwaltung und Upload-Eingang, in dieser Reihenfolge) schalten
# das Modul ein, und mit ihnen werden die drei Grenzen zur Pflicht.
SUITE_HOST_FILES=files.localtest.me,drop.localtest.me
FILES_MAX_DATEI_BYTES=12582912
FILES_AV_MAX_BYTES=12582912
FILES_MAX_ABLAUF_TAGE=7
FILES_AV_HOST=127.0.0.1
```

Alle Grenzen mit Begründung stehen in `.env.example`.

</details>

## Architektur

```mermaid
flowchart LR
    B([Browser]) -- "lagerbuch.example.org" --> T[Traefik]
    T --> P["src/proxy.ts<br/>Host → Modul<br/>Login- und Gruppenprüfung"]
    P -- "Rewrite auf /m/&lt;modul&gt;/…" --> M["src/app/m/&lt;modul&gt;/<br/>Seiten · _lib · _ui · _db"]
    M --> D[("/data/&lt;modul&gt;.db<br/>SQLite je Modul")]
    M -. "gemeinsam" .-> C["src/core<br/>Auth · Shell · Theme · Tabellen · Audit"]
```

| Baustein | Technik |
| --- | --- |
| Framework | Next.js 16 (App Router, React Server Components, React Compiler, `output: standalone`) |
| Oberfläche | Ant Design 6 mit eigenem Theme (`src/core/theme`), Hell/Dunkel per Cookie, Zeichen von Icons8 (`src/core/ikonen`) |
| Daten | Drizzle ORM und better-sqlite3, eine Datenbank **pro Modul** unter `DATA_DIR` (Standard `./.data`) |
| Anmeldung | Auth.js v5 mit Pocket ID (OIDC); Gruppen aus Pocket ID öffnen Apps und Verwaltung |
| Tests | Vitest (jsdom) und Playwright über mehrere Hosts |
| Auslieferung | Docker-Image `ghcr.io/rubenvitt/iuk-suite`, Multi-Arch |

**Wichtig zu wissen**

- **`src/proxy.ts` ist die Middleware** (Next.js 16). Sie löst den Host zum Modul auf und schreibt
  auf `/m/<modul>/…` um. Bei `requiresAuth: true` schickt sie Anonyme zum Login und Personen ohne
  passende Gruppe auf 403.
- **Apps mit Teil ohne Konto** stehen mit `requiresAuth: false` in der Registry. Dann prüft der
  Proxy **nichts**, und die App riegelt ihre Verwaltung selbst ab, serverseitig in `_lib/zugang.ts`
  (Vorbild `requireFeedbackAccess`). Eine neue App mit solchem Teil braucht denselben Riegel.
- **Objekt-Zugehörigkeit** innerhalb einer App kommt immer aus der Datenbank, nie aus einem
  URL-Parameter.
- **`src/core/`** enthält nur, was mindestens zwei Module heute brauchen. Modul-Interna sind keine
  Schnittstelle für andere Module.
- **Je Instanz konfigurierbar** über Umgebungsvariablen: `SUITE_HOST_<KEY>` (Domain),
  `SUITE_ADMIN_GROUP_<KEY>` (Verwaltung), `SUITE_ACCESS_GROUP_<KEY>` (Zugang). Die Zeitzone
  (Standard `Europe/Berlin`) stellst du im Portal unter Verwaltung ein.
- **Health:** `GET /api/health/<modul>` liefert Status, Commit und Version. Der Rollout prüft
  darüber, dass wirklich der neue Stand läuft.

## Tests

```bash
pnpm lint                 # ESLint
pnpm typecheck            # tsc --noEmit --pretty false (Exit-Code zählt)
pnpm test                 # Vitest
pnpm build                # next build
pnpm e2e                  # Playwright gegen next dev, eigener Port und DATA_DIR
pnpm e2e:gebaut           # wie die CI: erst bauen, dann gegen next start
pnpm e2e:pwa              # PWA-Specs, eigene Konfiguration
pnpm e2e:rueckmeldung     # Rückmeldeformular, eigene Konfiguration
```

Vor dem ersten `pnpm e2e` einmal `pnpm exec playwright install --with-deps chromium`.

Die CI verteilt die E2E-Specs nach Laufzeit auf Gruppen (`e2e/gruppen.json`). Eine neue Spec kommt
in die Gruppe mit der kürzesten Laufzeit; `scripts/e2e-gruppen.test.ts` prüft, dass jede Spec
genau einer Gruppe angehört.

> [!WARNING]
> Manche Fehler findet kein Tor, weil sie erst im echten Browser oder bei einem echten Request
> auftreten, etwa Compound-Komponenten von antd in einer Server Component (HTTP 500). Die Liste
> mit Abhilfe steht in [`CLAUDE.md`](CLAUDE.md) unter „Fallen“, Messungen dazu in
> [`docs/design/fallen.md`](docs/design/fallen.md). Lies sie, bevor du Oberfläche baust.

## Betrieb

| Thema | So läuft es |
| --- | --- |
| CI/CD | `.github/workflows/ci.yml`: Lint, Typen, Unit- und E2E-Tests, Multi-Arch-Image, Version, Tag, Release, Rollout über einen eigenen Runner (`scripts/deploy.sh`) |
| Versionen | Jeder Merge auf `main` bekommt `X.Y.Z` aus der Historie: `feat!` Major, `feat` Minor, sonst Patch (`scripts/version.mjs`); dazu eine Version je Modul |
| Stack | `compose.yaml` mit `suite`, `backup` und `ntfy` hinter Traefik; ClamAV ist ein gemeinsamer Stack des Servers im Netz `clamav` |
| Datenbanken | Volume `/data`; Migrationen laufen beim Start nach vorn (`src/core/bootstrap.ts`). Ein Image-Rollback rollt sie **nicht** zurück |
| Backup | Dienst `backup` ruft täglich `scripts/backup.sh`: konsistente SQLite-Kopien je Modul plus Dateien von `files` und `aufgaben`, extern per rclone, Fehlschlag per Healthcheck und Ping |
| Neue Domain | Host in `SUITE_HOST_<KEY>` **und** in `SUITE_TRAEFIK_RULE`, dann `docker compose up -d`. Rollback ist derselbe Weg rückwärts |
| Kennzahlen | Eigener Metrik-Port (`SUITE_METRIKEN_PORT`, im Stack 9464), siehe `docs/runbooks/telemetrie.md` |

Runbooks für Rollout, Versionierung, Backup und die Inbetriebnahme jeder App liegen in
[`docs/runbooks/`](docs/runbooks/).

## Ein neues Modul

1. Eintrag in `MODULES` (`src/core/registry.ts`), das Zeichen als Icons8-Name. Fehlt ein Zeichen,
   kommt es in `src/core/ikonen/katalog.ts`.
2. Unter `src/app/m/<key>/` ein `layout.tsx` mit der Shell-Variante aus der Registry und eine
   `page.tsx`. Ohne Seite antwortet der umgeschriebene Pfad mit 404.

Ein Modul **mit eigener Datenbank** braucht zusätzlich das Dreieck, sonst bricht der Start:

```text
src/app/m/<key>/_db/          schema.ts und migrations/
src/core/bootstrap.ts         Eintrag in MODULE_MIGRATIONS
Dockerfile                    COPY-Zeile für die Migrationen (fehlt sie, läuft es nur lokal)
```

Dazu `_lib/seedLokal.ts` für `pnpm seed:lokal` und eine Playwright-Spec in einer E2E-Gruppe.
`src/core/bootstrap.test.ts` und `scripts/seed-lokal.test.ts` prüfen, dass alles zusammenpasst.
Eine App, die Anwender sehen, bekommt im selben Commit eine Neuigkeit unter
`src/app/m/portal/_lib/neuigkeiten/`.

## Mitarbeiten

- **Commits** folgen Conventional Commits; der Präfix bestimmt die Versionsnummer.
- **Aufgaben** stehen in Zunder im Projekt „IDA“, der Link
  `https://zunder.rubeen.dev/#/aufgabe/<uuid>` gehört in den Commit-Body.
- **Release Notes** gibt es nur für neue Features und für Änderungen, nach denen jemand suchen
  würde. Regeln in [`docs/release-notes.md`](docs/release-notes.md).
- **Oberfläche** folgt [`docs/design/README.md`](docs/design/README.md), Wörter und Anrede
  [`docs/design/wortliste.md`](docs/design/wortliste.md).
- **Cloud-Sitzungen** ohne `git-lfs`: `scripts/cloud-lfs.sh` holt die Medien unter `public/`.

## Dokumentation

| Ort | Inhalt |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Projektregeln, Fallen, Konventionen |
| [`docs/design/`](docs/design/) | Querschnittsregeln der Oberfläche und Referenzentwürfe |
| [`docs/runbooks/`](docs/runbooks/) | Betriebsanleitungen |
| [`docs/superpowers/specs/`](docs/superpowers/specs/) | Entwürfe je Modul und Querschnittsthema, mit Begründungen |
| [`docs/superpowers/plans/`](docs/superpowers/plans/) | Umsetzungspläne dazu |
| [`docs/spikes/`](docs/spikes/), [`docs/abnahme/`](docs/abnahme/) | Vorversuche und Abnahmeprotokolle |
| [`apps/einsatzbuch/`](apps/einsatzbuch/) | Desktop-App des Einsatztagebuchs |
| [`website/`](website/) | Website bereitstand.de, statisch und getrennt von der Suite |

## Lizenz

Copyright (C) 2026 Ruben Vitt

Der Quellcode ist offen und steht unter
[Creative Commons Namensnennung – Nicht kommerziell – Weitergabe unter gleichen Bedingungen 4.0 International](LICENSE)
(SPDX: `CC-BY-NC-SA-4.0`). Du darfst ihn nutzen, weitergeben und ändern, aber nicht kommerziell.
Gibst du eine geänderte Fassung weiter, dann unter derselben Lizenz und mit Nennung des Urhebers.
Es gibt keine Gewährleistung.

Nicht unter dieser Lizenz stehen:

- Zeichen von Icons8 (`src/core/ikonen/`): Lizenz von Icons8, nicht unter dieser Lizenz weitergebbar.
- Schriften: die Lizenz ihrer Schriftfamilie (meist SIL Open Font License 1.1).
- Bilder, Fotos und Grafiken Dritter: die Lizenz ihrer Quelle.
- Namen, Marken und Zeichen Dritter: Diese Lizenz gibt kein Recht, sie zu verwenden.
