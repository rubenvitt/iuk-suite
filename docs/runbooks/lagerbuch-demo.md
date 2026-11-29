# Runbook: Übungsinstanz des Lagerbuchs für einen Dienstabend

Am Dienstabend üben Helfer den Fahrzeug-Check, die Entnahme aus dem Handlager und das Ablegen in die
Entnahmebox, in der echten Oberfläche und mit echt geschriebenen Buchungen. Gebucht wird in eine Kopie
der Datenbank auf einer eigenen Instanz. Die Produktivdaten werden dabei nicht berührt.

Entwurf und Begründung: `docs/superpowers/specs/2026-11-29-lagerbuch-demo-instanz-design.md`.
Auf dem Bildschirm und auf dem Papier heißt das Ganze „Dienstabend“; `demo` steht nur in Namen von
Dateien, Variablen und Pfaden.

## 1. Was die Übungsinstanz ist

- Ein zweiter Compose-Stack aus demselben Image, mit eigenem Datenordner `/data/iuk-suite-demo`,
  eigener Adresse `lagerbuch-demo.iuk-ue.de` und `SUITE_DEMO=1`. Mit dieser Variable steht über jeder
  Lagerbuch-Seite das Band „Dienstabend: Hier wird nur zur Übung gebucht.“
- Ihre `lagerbuch.db` entsteht aus einer Sicherung der echten Datenbank. `pnpm demo:lagerbuch` sperrt
  darin alle echten Codes, klont das gewählte Fahrzeug je angegebenem Namen und legt eigene Übungscodes an.
- Alle anderen Einheiten (die Originale, übrige Fahrzeuge, Taschen) werden aus der Übungsdatenbank
  entfernt, samt Buchungen und Codes. Übrig bleiben die Kopien, das Handlager und die Entnahmebox.
- Jede Kopie bekommt den Namen aus `--namen`. Trägt ein echtes Fahrzeug denselben Namen, übernimmt die Kopie
  sein Kennzeichen und das echte wird in der Übungsdatenbank stillgelegt. Handlager, Schränke und
  Entnahmebox gibt es einmal, für alle Teams gemeinsam.

## 2. Grenzen

- Die Bestände sind ein Schnappschuss vom Zeitpunkt der Sicherung. Was danach echt gebucht wird, steht
  nicht in der Übungsinstanz. Aktuell wird sie nur durch erneutes Aufsetzen.
- Nichts fließt zurück: Keine Buchung des Abends kommt je in die Produktivdatenbank.
- Das Handlager wird nicht aufgestockt. Mehrere Teams füllen aus einem Bestand nach, späte Teams können
  auf „nicht genug Bestand“ stoßen. Team B sieht, was Team A entnommen hat.
- Die Plombennummern der Kopien sind die des echten Fahrzeugs. Setzt ein Team eine neue Nummer, gilt
  sie nur in seiner Kopie.
- Geklont werden Soll, Bestand, Plomben, Geräte, Sauerstoffflaschen mit Messungen, BZ-Geräte, Verfall
  und die Check-Historie. Nicht geklont werden Mängel, BZ-Kontrollen und Taschen. Barcodes von Geräten
  bleiben in den Kopien leer.
- Das echte Fahrzeug ist in der Übungsinstanz stillgelegt, damit es niemand als Ziel wählt.
- Der Team-Code öffnet Entnahme, Box und Check und landet nach dem Scan im Check der eigenen
  Fahrzeugkopie. Das Ziel einer Entnahme wählt das Team einmal selbst; zur Auswahl stehen alle aktiven
  Einheiten, auch die Kopien der anderen Teams.
- Ein echtes Kärtchen gilt in der Übungsinstanz nicht, ein Übungscode nicht in der echten. Trotzdem
  bucht echt, wer am Abend ein echtes Kärtchen scannt. Davor schützen nur abgedeckte Kärtchen und das Band.

## 3. Sicherung holen

Quelle ist die nächtliche Sicherung des Backup-Sidecars (`backup-sidecar.md`), nie die laufende
Produktivdatei. Im Verzeichnis des Produktiv-Stacks auf dem Server:

```bash
docker compose exec backup ls /backups                    # jüngsten <Zeitstempel>.tar.gz wählen
docker compose cp backup:/backups/<Zeitstempel>.tar.gz /tmp/
tar -xzf /tmp/<Zeitstempel>.tar.gz -C /tmp <Zeitstempel>/lagerbuch.db
```

Nur `lagerbuch.db` wird gebraucht. Die Datei enthält echte Daten: auf den eigenen Rechner holen
(`scp`), dort nicht ins Repo legen und nach dem Aufsetzen wieder löschen, ebenso die Reste unter `/tmp`.

## 4. Übungsdatenbank bauen (lokal)

Das Skript läuft lokal im Repo, nicht im Container: Das Suite-Image enthält kein `tsx`.

```bash
pnpm demo:lagerbuch --quelle ~/sicherung/lagerbuch.db --ziel ~/dienstabend \
  --fahrzeug "RTW 1" --namen "RTW 1,RTW 2,RTW 3" --basis https://lagerbuch-demo.iuk-ue.de
```

- `--fahrzeug` nimmt ID, Kennung oder den genauen Namen. Ist die Angabe mehrdeutig oder unbekannt,
  bricht der Lauf ab und nennt die Treffer.
- `--namen` sind die Namen der Kopien, durch Komma getrennt; je Name eine Kopie mit eigenem Code.
- `--quelle` wird nur gelesen und darf nicht im Zielordner liegen.
- Im Zielordner liegen danach `lagerbuch.db` und `dienstabend-codes.html`. Eine dort schon vorhandene
  `lagerbuch.db` wird nicht überschrieben, sondern als `lagerbuch.<JJJJMMTT-hhmmss>.db` (Zeit in UTC)
  beiseitegelegt. Scheitert der Lauf, bleibt der Zielordner, wie er war.
- Die Ausgabe nennt jeden Code mit seiner Adresse und die Pfade der beiden Dateien.

Eine schon vorbereitete Datenbank lässt sich nicht ein zweites Mal vorbereiten. Für einen neuen Abend
wieder bei der Sicherung anfangen.

## 5. Auf den Server legen

Im Verzeichnis des Übungs-Stacks (`~/server/compose/iuk-suite-demo/`):

```bash
docker compose stop suite
# Stand des letzten Abends aufheben. Nach dem Stoppen ist das WAL eingearbeitet; liegen trotzdem
# noch lagerbuch.db-wal oder -shm daneben, ziehen sie unter demselben neuen Namen mit um.
mv /data/iuk-suite-demo/lagerbuch.db /data/iuk-suite-demo/lagerbuch.$(date +%Y%m%d).db
cp ~/dienstabend/lagerbuch.db /data/iuk-suite-demo/lagerbuch.db
chown 1001:1001 /data/iuk-suite-demo/lagerbuch.db        # Nutzer des Containers (SUITE_USER)
docker compose start suite
```

Die Datei wird nur bei gestopptem Container getauscht. Danach `https://lagerbuch-demo.iuk-ue.de`
öffnen: Das Band muss zu sehen sein, und ein Team-Code muss im Check seiner Fahrzeugkopie landen.

## 6. Am Abend

1. `dienstabend-codes.html` im Browser öffnen und auf A4 drucken. Jeder Code steht in einem blauen
   Kasten mit der Aufschrift „Dienstabend“.
2. Team-Codes ins Fahrzeug, Handlager- und Schrank-Codes ans Handlager, den Box-Code an die
   Entnahmebox hängen. **Die echten Kärtchen und Schranketiketten abdecken.** Artikeletiketten bleiben;
   Artikel wählen die Teams aus der Liste des Schranks.
3. Teams üben. Alle arbeiten am selben echten Fahrzeug, jedes an seiner eigenen Kopie.
4. Danach die Codes wieder einsammeln und die Abdeckungen entfernen.

## 7. Auswerten

In der Verwaltung der Übungsinstanz, ohne neue Ansicht:

- **Journal**, gefiltert auf den Abend und auf die Fahrzeugkopie des Teams. Jede Entnahme mit Ziel und
  jeder Eintrag in die Box nennt die Kopie, der Check ohnehin. Als Quelle steht der Name der Kopie … oder, wenn
  über einen Ortscode gebucht wurde, „Dienstabend Handlager“, „Dienstabend <Schrank>“,
  „Dienstabend Entnahmebox“. Die Anfangsbestände der Kopien stehen als Korrektur vom „System“ mit dem
  Kommentar „Anfangsbestand für den Dienstabend“ im Journal.
- **Checks** je Fahrzeugkopie.

## 8. Nach dem Abend

```bash
docker compose stop suite          # im Verzeichnis des Übungs-Stacks
```

Die `lagerbuch.db` des Abends bleibt im Datenordner liegen, bis sie beim nächsten Aufsetzen
beiseitegelegt wird. Sicherung und Zwischenstände auf dem eigenen Rechner löschen.

## 9. Der Stack

Der Stack liegt auf dem Server, nicht im Repo. **Das Listing ist ein Entwurf nach `compose.yaml` des
Produktiv-Stacks und noch nicht gelaufen**; es wird beim Einrichten auf dem Server ergänzt.

```yaml
# ~/server/compose/iuk-suite-demo/compose.yaml
services:
  suite:
    image: ghcr.io/rubenvitt/iuk-suite:latest
    restart: unless-stopped
    user: "1001:1001"
    env_file: .env
    environment:
      - DATA_DIR=/data
      - SUITE_DEMO=1
      - SUITE_HOST_LAGERBUCH=lagerbuch-demo.iuk-ue.de
      - AUTH_TRUST_HOST=true
    volumes:
      - /data/iuk-suite-demo:/data
    networks: [proxy]
    labels:
      - traefik.enable=true
      - traefik.docker.network=proxy
      - traefik.http.routers.iuk-suite-demo.rule=Host(`lagerbuch-demo.iuk-ue.de`)
      - traefik.http.routers.iuk-suite-demo.entrypoints=web
      - traefik.http.services.iuk-suite-demo.loadbalancer.server.port=3000
networks:
  proxy:
    external: true
```

In die `.env` des Übungs-Stacks gehören:

- ein **eigenes** `LAGERBUCH_HELFER_SITZUNG_SECRET` (ein Helfer-Cookie der echten Instanz gilt dann nicht),
- `AUTH_SECRET`, `AUTH_URL`, `AUTH_COOKIE_DOMAIN` und die `POCKET_ID_*`-Werte wie im Produktiv-Stack,
  damit die Anmeldung der Verwaltenden auch auf der Übungsadresse gilt,
- **keine** ntfy-Werte; der Stack hängt auch nicht im Netz `ntfy`.

Die Domain legt `compose/cloudflared/cf-host add` an. Einen Backup-Sidecar hat der Stack nicht.

Offen und beim Einrichten zu klären (Entwurf, Abschnitt „Offen für den Bau“):

1. Ob zwei Instanzen mit demselben `AUTH_SECRET` sich beim Auffrischen der Sitzung das Refresh-Token
   von Pocket ID gegenseitig entwerten. Wenn ja: Die Übungsinstanz frischt nicht auf, oder sie bekommt
   einen eigenen Pocket-ID-Client.
2. Ob der Stack `clamav` braucht. Im Produktiv-Stack wartet `suite` per `depends_on` darauf; das
   Listing oben lässt den Dienst weg.
