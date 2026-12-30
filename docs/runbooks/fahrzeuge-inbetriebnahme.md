# Runbook: Inbetriebnahme des Moduls `fahrzeuge`

Das Modul führt die Fahrzeuge und Anhänger der Bereitschaft als Stammdaten der Suite (Epic IDA-254).
Einsatzbuch, Lagerbuch und Funkgeräte übernehmen von hier Funkrufname, Funkkenner, Kennzeichen, Typ
und Standort über die eine veröffentlichte Funktion `bereitgestellteFahrzeuge()`
(`src/app/m/fahrzeuge/_lib/bereitstellung.ts`). Bis die Kopplungen gebaut sind (IDA-257 bis IDA-259),
pflegt jede App ihre Fahrzeuge weiter selbst.

## 1. Gruppen in Pocket ID

| Variable | Vorgabe | Bedeutung |
| --- | --- | --- |
| `SUITE_ACCESS_GROUP_FAHRZEUGE` | `fahrzeuge-nutzer,fahrzeuge-admin` | Liste ansehen |
| `SUITE_ADMIN_GROUP_FAHRZEUGE` | `fahrzeuge-admin` | anlegen, ändern, außer Dienst stellen |

Beide Gruppen öffnen das Modul. Der Suite-Admin darf verwalten, braucht aber eine der beiden Gruppen,
sonst lässt ihn schon die Middleware nicht durch. Die Gruppen müssen in Pocket ID existieren, bevor das
Modul erreichbar ist; ohne Überschreibung in der `.env` gelten die Vorgaben.

## 2. Umgebung

```
SUITE_HOST_FAHRZEUGE=fahrzeuge.iuk-ue.de
```

Der Host braucht wie jedes Modul einen DNS-Eintrag und eine Traefik-Regel auf den Suite-Container.
Die Datenbank `fahrzeuge.db` legt der Boot-Pfad an (`MODULE_MIGRATIONS`); sie gehört ins nächtliche
Backup wie die anderen Moduldatenbanken (`backup-sidecar.md`).

Der Technische Check (`/technik`, IDA-490) öffnet nach dem Fahrzeug-QR im Lagerbuch ohne Anmeldung, für
genau ein Fahrzeug und zwei Stunden. Übergang und Sitzung signiert `FAHRZEUGE_TECHNIK_SITZUNG_SECRET`;
ohne den Wert wird er aus `AUTH_SECRET` abgeleitet. Fotos der Meldungen liegen unter
`DATA_DIR/fahrzeuge/meldungen` und `DATA_DIR/fahrzeuge/ergaenzungen` und gehören mit ins Backup. Den Weg
aus dem Lagerbuch gibt es nur für Einheiten der Art „Fahrzeug“, die mit einem Fahrzeug verknüpft sind.

### Löschfrist für Mängelfotos (IDA-523, IDA-525)

`MANGELFOTOS_LOESCHEN_NACH_MONATEN` gilt für dieses Modul, das Lagerbuch und die Gerätewartung. Ohne den
Wert, und bei einem unlesbaren, wird nichts gelöscht. Mit Wert verschwinden die Fotos erledigter Mängel so viele Monate nach dem
Erledigen; die Meldung selbst bleibt. In Fahrzeuge zählt der letzte Eintrag im Verlauf, wenn er später liegt als
das eingetragene Erledigt-Datum. Der Lauf kommt zehn Minuten nach dem Start und dann alle sechs Stunden. In
älteren Sicherungen stehen die Fotos noch, bis diese ablaufen.

## 3. Erste Daten

Bis zum Erstimport (IDA-256) werden Fahrzeuge von Hand unter **Fahrzeug anlegen** erfasst. Der
Erstimport liest danach die Fahrzeuge aus Einsatzbuch, Lagerbuch und Funkgeräten, schlägt Zuordnungen
vor und legt erst nach Bestätigung an; Fahrzeuge, die schon hier stehen, werden dabei zugeordnet, nicht
doppelt angelegt.

## 4. Was hier bewusst fehlt

- **Löschen.** Ein ausgemustertes Fahrzeug wird außer Dienst gestellt. Andere Apps verweisen auf seine
  Kennung, und versiegelte Einsätze im Einsatzbuch tragen sie.
- **Fachdaten** wie Sollbestand, Funkgeräte oder Einsatzhistorie. Sie bleiben in ihren Apps.

## Meldelink und Turnstile

Sind `TURNSTILE_SITE_KEY` und `TURNSTILE_SECRET` gesetzt, verlangt „Mangel melden“ über den Meldelink ein
Turnstile-Token. Der Host muss im Cloudflare-Widget als Domain stehen und, falls `TURNSTILE_HOSTNAMES` gesetzt
ist, auch dort. Mit Konto und über das Lagerbuch läuft die Seite ohne Turnstile.
Meldungen über den Meldelink und über das Lagerbuch sind je Fahrzeug, je Link bzw. Karte und insgesamt begrenzt
(`_lib/technik/bremse.ts`); darüber kommt „Gerade kommen zu viele Meldungen an“. Ein Meldelink sperrt dabei keinen anderen:
ist ein Stundenbudget verbraucht, gehen je Link und Fahrzeug noch zwei Meldungen je Stunde durch. Welcher Link flutet, steht im
Audit-Log (`fahrzeuge:meldelink:<id>`); diesen Link widerrufen. Ein Neustart setzt die Zähler zurück.
