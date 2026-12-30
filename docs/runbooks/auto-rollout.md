# Runbook — automatischer Rollout nach dem main-Lauf

Für den Server-Agenten und den Betreiber. Richtet ein, dass ein grüner `main`-Lauf die
Suite auf dem Server ausrollt — **auf einen Klick zur Freigabe**, nicht unbeaufsichtigt.

Bis heute war ein Update eine Runbook-Sitzung (`suite-update-webfinger.md`, Teil A):
Image ziehen, Revision von Hand vergleichen, `up -d`, Health abwarten, prüfen. Diese
Schritte verschwinden nicht — sie ziehen in `scripts/deploy.sh` um und laufen dort in
derselben Reihenfolge, nur jedes Mal gleich.

**Drei Teile:**

- **Teil A — einmalig:** Runner, Environment, Variablen. Danach ist der Rollout scharf.
- **Teil B–D — laufender Betrieb:** was bei jedem Rollout passiert, wie man es prüft,
  wie man zurückgeht.
- **Teil E–F — Störungen und das Abschalten.**

> **Was der Rollout mit ausrollt, und was nicht:** Die drei Stack-Dateien
> (`compose.yaml`, `scripts/backup.sh`, `scripts/backup-sidecar.sh`; bis INFRA-25 auch
> `clamd.files.conf`)
> tauscht er seit DRK-509 **selbst** gegen den Repo-Stand aus — aber nur, solange sie auf
> dem Server noch genau so liegen, wie ein früherer Rollout sie abgelegt hat. Eine **von
> Hand geänderte** Datei überschreibt er nicht, er **bricht ab, bevor er etwas anfasst**.
> Der Grund steht in `suite-update-webfinger.md` (A2): die Server-`.env` führte am
> 19.07.2026 ein `ADMIN_GROUP`, das die Repo-Vorlage nie hatte; wer solche Dateien
> ungeprüft übernimmt, verliert stille Einstellungen. Die **`.env`** rollt er nie aus —
> eine neue Variable ohne Wert dort ist ein Abbruch vor dem Austausch. Siehe **E2**.

---

# Teil A — Einrichtung (einmalig)

## A0. Vorbedingung, ohne die hier nicht weitergemacht wird

**Dieses Repository ist öffentlich, und der Rollout braucht einen selbst gehosteten
Runner auf dem Produktivserver.** Das ist die eine Kombination, vor der GitHub in seiner
eigenen Dokumentation ausdrücklich warnt, und der Grund ist kein theoretischer:

Bei einem `pull_request` aus einem **Fork** benutzt GitHub die Workflow-Datei aus dem
**Merge-Stand**, also einschließlich der Änderungen des Forks. Wer einen Fork anlegt und
darin `runs-on: ubuntu-latest` in `runs-on: [self-hosted, iuk-suite-prod]` ändert, führt
mit dem nächsten PR beliebigen Code auf der Maschine aus, auf der die Suite läuft — mit
Zugriff auf den Docker-Socket, also faktisch als root. Die drei Riegel im `deploy`-Job
(`if: refs/heads/main`, Environment mit Reviewer, `needs: merge`) greifen dagegen
**nicht**: der Angreifer benutzt nicht diesen Job, er schreibt sich einen eigenen.

Der Schalter, der es abstellt, ist eine Einstellung und keine Zeile im Repo:

> **GitHub → Settings → Actions → General → „Fork pull request workflows from outside
> collaborators" → `Require approval for all external contributors`.**

Damit startet ein PR aus einem Fork **gar nicht erst**, bevor jemand mit Schreibrecht ihn
freigibt. Die Vorgabe für öffentliche Repos ist die schwächere Stufe („first-time
contributors") — die reicht hier nicht.

**Prüfen und setzen, bevor der Runner registriert wird. Ist der Schalter nicht gesetzt,
gehört der Runner nicht auf diese Maschine.** Wer das nicht will, nimmt eine der
Alternativen aus der Entscheidung vom 16.08.2026 (Portainer-Webhook oder SSH aus der
Action) — beide brauchen keinen Runner am Server.

Zwei weitere Punkte derselben Art, kürzer, aber nicht optional:

- **Der Runner läuft NICHT als root.** Er braucht genau zwei Rechte: die Mitgliedschaft
  in der Gruppe `docker` und Schreibrecht auf das Stack-Verzeichnis. Die
  `docker`-Mitgliedschaft ist bereits root-gleichwertig — deshalb kein zusätzliches
  `sudo`, und deshalb auch kein zweiter Dienst auf demselben Konto.
- **Auf dem Runner liegen keine dauerhaften Registry-Zugangsdaten.** Der `deploy`-Job
  meldet sich mit dem `GITHUB_TOKEN` **dieses Laufs** an ghcr.io an und meldet sich im
  letzten Schritt wieder ab (`docker logout`). Ein PAT auf der Platte wäre bequemer und
  überlebte den Lauf — genau das soll er nicht.

## A1. Stack-Verzeichnis mit dem Repo angleichen

Der Rollout gleicht **drei Dateien** mit dem Repo ab: `compose.yaml` und — seit dem
Backup-Sidecar (DRK-185) — `scripts/backup.sh` und `scripts/backup-sidecar.sh`
(`clamd.files.conf` gehört seit INFRA-25 nicht mehr dazu, clamd ist der gemeinsame Stack
des Servers, E10). Austauschen darf er sie nur, wenn er sie selbst dort abgelegt
hat; das merkt er sich in **`.rollout-stack.sha256`** im Stack-Verzeichnis (E2). Diese
Merkliste schreibt der erste Lauf, in dem alle drei **identisch** mit dem Repo sind — bis
dahin bricht jeder abweichende Lauf in Schritt 1 ab. Also einmal sauber angleichen.

> ⚠️ **Die beiden Backup-Skripte liegen in einem Unterverzeichnis**
> (`$SUITE_STACK_DIR/scripts/`), weil die `compose.yaml` sie von dort per Bind-Mount in
> den Dienst `backup` reicht. Einrichtung, rclone-Ziel und Probelauf stehen in
> `docs/runbooks/backup-sidecar.md`; hier geht es nur um den Gleichstand.

```bash
cd <Verzeichnis mit der compose.yaml der Suite>     # dieser Pfad wird gleich SUITE_STACK_DIR
pwd

docker compose version --short                      # muss >= 2.24 sein (env_file: required)
cp compose.yaml compose.yaml.bak-$(date +%F)        # Rückweg sichern

# Erst diffen, DANN übernehmen — die Server-Datei kann Einträge führen, die die
# Repo-Vorlage nie hatte (Historie: ADMIN_GROUP am 19.07.2026).
diff compose.yaml <Repo>/compose.yaml
```

Jede `environment:`-Zeile, die **nur in der Server-Datei** steht, gehört als Zeile in die
`.env` (sie kommt über `env_file` in den Container). Danach beide Dateien aus dem Repo
übernehmen — `compose.yaml` bringt in diesem Stand genau eine Änderung mit:

```yaml
image: ${SUITE_IMAGE:-ghcr.io/rubenvitt/iuk-suite:latest}
```

`SUITE_IMAGE` ist **nicht** von Hand zu setzen; der Rollout schreibt dort den Digest des
ausgerollten Standes hinein. Ohne die Variable bleibt alles wie bisher (`:latest`).

Prüfen, dass die Substitution steht und die Suite unverändert läuft:

```bash
docker compose config | grep -E 'image:|routers.iuk-suite.rule'
docker compose up -d && docker compose ps        # muss healthy bleiben
```

Zuletzt: der Runner-Nutzer muss in dieses Verzeichnis schreiben dürfen — der Rollout
pinnt dort eine Zeile in der `.env`.

```bash
sudo chown -R <runner-nutzer>: <SUITE_STACK_DIR>
sudo -u <runner-nutzer> test -w <SUITE_STACK_DIR>/.env && echo "schreibbar"
```

## A2. Runner registrieren

Architektur zuerst feststellen — das Paket unterscheidet sich:

```bash
uname -m        # aarch64 -> arm64 | x86_64 -> x64
```

Dann **GitHub → Settings → Actions → Runners → New self-hosted runner**. Die Seite nennt
die aktuelle Runner-Version und den Registrierungs-Token (der läuft nach einer Stunde
ab); hier steht der Ablauf, nicht die Version:

```bash
sudo -u <runner-nutzer> -H bash
mkdir -p ~/actions-runner && cd ~/actions-runner
# curl + tar exakt so, wie die GitHub-Seite sie zeigt (Version und Prüfsumme von dort)

./config.sh \
  --url https://github.com/rubenvitt/iuk-suite \
  --token <TOKEN von der Seite> \
  --name  <servername> \
  --labels iuk-suite-prod \
  --unattended
exit

# Als Dienst, damit er einen Neustart überlebt:
cd ~<runner-nutzer>/actions-runner
sudo ./svc.sh install <runner-nutzer>
sudo ./svc.sh start
sudo ./svc.sh status
```

> ⚠️ **Das Label `iuk-suite-prod` ist wörtlich zu nehmen.** `runs-on: [self-hosted,
> iuk-suite-prod]` in `.github/workflows/ci.yml` sucht genau diese Kombination. Ein
> Tippfehler ergibt keinen Fehler, sondern einen Job, der bis zum Timeout **wartet** —
> das Fehlerbild aus E1.

Der Runner muss Docker sprechen können:

```bash
sudo usermod -aG docker <runner-nutzer>
sudo ./svc.sh stop && sudo ./svc.sh start     # Gruppenmitgliedschaft greift erst neu
sudo -u <runner-nutzer> docker ps             # muss ohne sudo eine Liste zeigen
```

In der Runner-Liste des Repos muss er jetzt als **Idle** stehen.

## A3. Environment `produktion` mit Freigabe anlegen

**GitHub → Settings → Environments → New environment → `produktion`** (der Name ist
wörtlich, `ci.yml` verweist darauf), dann dort:

- **Required reviewers:** `rubenvitt` (ohne diesen Eintrag läuft der Rollout ohne Klick
  durch — das ist die Entscheidung vom 16.08.2026, und sie steckt nur hier, nicht im
  Repo).
- **Deployment branches and tags:** `Selected branches` → `main`. Zweites Schloss neben
  dem `if:` im Job.
- **Environment secrets:** keine. Der Rollout braucht keine.

## A4. Repository-Variablen setzen — das ist zugleich der Einschalter

**GitHub → Settings → Secrets and variables → Actions → Variables → New repository
variable.** Es sind *Variables*, keine *Secrets*: nichts davon ist geheim, und Variablen
sind im Job-Protokoll lesbar, was bei der Fehlersuche zählt.

| Variable | Pflicht | Wert (Beispiel) | Wirkung |
|---|---|---|---|
| `SUITE_STACK_DIR` | **ja** | `/opt/iuk-suite` | Verzeichnis mit `compose.yaml` und `.env`. **Solange sie fehlt, wird der `deploy`-Job übersprungen** — sie ist der Ein-/Ausschalter. |
| `SUITE_HEALTH_URL` | nein | `https://iuk-ue.de/api/health/portal` | Öffentliche Gegenprobe nach dem Rollout. Nicht gesetzt = diese Vorbelegung. `aus` schaltet sie ab. |
| `SUITE_BACKUP_CMD` | nein | siehe unten | Sicherung **vor** dem Austausch. Nicht gesetzt = keine, mit Warnung im Protokoll. |
| `SUITE_DEPLOY_UEBERGABE` | nein | `aus` | Nicht gesetzt = Übergabe ohne Ausfallzeit (Teil B). `aus` = der alte Neustart per `docker compose up -d`, mit kurzer Lücke. |

Für `SUITE_BACKUP_CMD` ist der ganze Befehl der Wert. Seit dem Backup-Sidecar (DRK-185)
ist das der Dienst selbst — er braucht **keine Host-Pfade mehr**, weil die Volumes in
seinem Container schon an der richtigen Stelle gemountet sind:

```
SUITE_BACKUP_CMD=docker compose run --rm backup /bin/sh /opt/backup/backup-sidecar.sh einmal
```

> ⚠️ **`run --rm` und nicht `exec`.** Der Dienst soll auch dann sichern, wenn sein
> Container gerade nicht läuft — und genau das ist bei einem gescheiterten Rollout der
> wahrscheinliche Fall. Der frühere Wert rief `backup.sh` direkt auf dem Host und musste
> dafür `DATA_DIR` und `BLOB_DIR` auf die Volume-Pfade zeigen
> (`/var/lib/docker/volumes/files_data/_data`); genau diese Zeile war die, die man
> vergisst. Wer noch den alten Wert gesetzt hat: er funktioniert weiter, solange der Host
> `sqlite3`, `tar` und `rsync` mitbringt.

> **Warum das mehr ist als Vorsicht:** der Rollback in Teil D tauscht das **Image**
> zurück, nicht die **Daten**. Die Boot-Instrumentation migriert beim Start nach vorn;
> ein Stand, der eine Spalte umbenennt, ist mit dem alten Image nicht mehr lesbar. Ohne
> Sicherung ist der Rollback in genau diesem Fall keiner.

## A5. Probelauf

**GitHub → Actions → CI → Run workflow → Branch `main`.** Der Lauf geht durch `checks`,
`e2e`, `test`, `build`, `merge` (~10 min) und bleibt dann stehen:

> **Review pending deployments** → `produktion` → **Approve and deploy**

Danach im Protokoll des `deploy`-Jobs die neun Schritte mitlesen. Grün heißt: Schritt 7
hat die Revision der laufenden Instanz mit dem Commit dieses Laufs verglichen — nicht nur
„es antwortet etwas".

Am Ende steht eine Zusammenfassung am Lauf (Commit, Digest, Rückweg, Stack). **Den
Rückweg-Digest beim ersten Lauf notieren**, solange es noch keinen aus einem vorherigen
Rollout gibt.

---

# Teil B — Was bei jedem Rollout passiert

Reihenfolge in `scripts/deploy.sh`. Die Trennlinie liegt zwischen 4 und 5: **bis
einschließlich Schritt 4 ist ein Abbruch folgenlos**, danach greift der Rollback.

| # | Schritt | Bei Fehlschlag |
|---|---|---|
| 0 | Voraussetzungen (Verzeichnis, `.env` schreibbar, Compose v2) | Abbruch, nichts angefasst |
| 1 | Die vier Stack-Dateien gegen Repo und Merkliste; neue `compose.yaml` gegen die `.env` auflösen | von Hand geändert oder Variable fehlt → Abbruch → **E2** |
| 2 | `docker pull :latest`, Revision aus **Label und ENV** prüfen | überholt → **grün beendet**, sonst Abbruch → **E3/E4** |
| 3 | Rückweg festhalten (gepinnter Digest, sonst laufender Container) | Warnung, kein Abbruch |
| 4 | `SUITE_BACKUP_CMD`, falls gesetzt | Abbruch — kein Rollout ohne Sicherung |
| 5 | Alte Stack-Dateien nach `.rollout-vorher/`, neue ablegen, Merkliste schreiben, Digest pinnen, übrige Dienste nachziehen, dann den **neuen suite-Container neben dem alten** starten (`--scale suite=2 --no-recreate`) | ab hier: Rollback von Image **und** Stack-Dateien |
| 6 | Auf `healthy` **des neuen** warten (bis 300 s) | nur der neue geht → **E5** |
| 7 | `revision` aus `/api/health/portal` **im neuen Container** vergleichen | nur der neue geht → **E6** |
| 7b | 5 s warten (Traefik übernimmt den neuen), alten per SIGTERM stoppen (30 s Gnadenfrist), entfernen, Compose auf 1 | nur Warnung → **E9** |
| 8 | Öffentliche Gegenprobe über Traefik | nur Warnung → **E7** |
| 9 | Zusammenfassung an den Lauf schreiben | — |

## Übergabe ohne Ausfallzeit (seit 04.11.2026)

Bis dahin stoppte `docker compose up -d` in Schritt 5 den alten Container, bevor der neue
`healthy` war; in dieser Spanne hatte Traefik keinen Server und antwortete auf **allen**
Modul-Hosts mit 404. Am 04.11.2026 konnte so ein Helfer einen Fahrzeugcheck nicht
absenden. Jetzt läuft der alte weiter, bis der neue gesund **und** als richtiger Commit
bewiesen ist; Traefik balanciert in der Zwischenzeit über beide (gleiche Labels, gewollt).
Scheitert der neue, wird nur er entfernt — Nutzer merken davon nichts.

Den alten Weg gibt es weiter: beim **ersten Rollout** (kein laufender suite-Container)
und mit `SUITE_DEPLOY_UEBERGABE=aus` (A4).

Was in der Überlappung (typisch unter einer Minute) gilt:

- **Zwei Prozesse auf denselben SQLite-Dateien.** WAL und `busy_timeout = 5000` tragen
  das, weil `suite_data` ein lokales Volume ist. Liegt das Volume je auf einem
  Netzdateisystem, die Übergabe abschalten.
- **Der neue migriert, während der alte noch läuft.** Eine zerstörende Migration
  (Spalte umbenannt oder gelöscht) bricht den alten Code in diesem Fenster. Solche
  Änderungen über zwei Releases verteilen: erst nicht mehr lesen, dann entfernen.
- **Hintergrundarbeit läuft doppelt.** Bis auf den Push ist alles idempotent. Der
  Sofort-Push beginnt 60 s, der Wochen-Push 2 min nach dem Boot; doppelt käme eine
  Mitteilung nur bei einer Überlappung über 60 s. Deshalb die Gnadenfrist nicht ohne
  Grund hochsetzen (`SUITE_DEPLOY_GNADE`, Vorgabe 30 s).

> ⚠️ **Restfenster.** Traefik nimmt den alten Container erst beim Docker-Ereignis `die`
> aus dem Router (plus bis zu 2 s Drosselung), nicht schon bei SIGTERM. Next.js schließt
> seinen Listener aber sofort bei SIGTERM. In diesen etwa zwei Sekunden bekommt ein Teil
> der neuen Anfragen 502 (vorher: alle Anfragen 404, die ganze Bootzeit lang) — viel
> kürzer, aber nicht null. Schließen
> ließe es sich mit einem aktiven Traefik-Healthcheck am Service
> (`loadbalancer.healthcheck.*`, Takt 1 s), der den alten bei geschlossenem Listener
> sofort herausnimmt, oder zusätzlich mit einer Verzögerung zwischen SIGTERM und
> `server.close()` in der Anwendung. Beides ist bewusst noch nicht gebaut.

Zwei Entscheidungen darin, die man beim Lesen sonst für Nachlässigkeit hält:

- **Schritt 2 zieht das Tag mit `docker pull`, nicht mit `docker compose pull`.** In der
  `.env` steht nach dem ersten Rollout ein **Digest**; `compose pull` zöge genau den —
  also den alten Stand — und der Rollout liefe ins Leere, ohne dass etwas rot wird.
- **Schritt 8 löst keinen Rollback aus.** Schritt 7 hat den Container bereits bewiesen.
  Was hier scheitern kann, ist der *Weg* dorthin (Traefik, DNS/Hairpin, TLS) — und einen
  Routing-Fehler behebt ein Image-Rollback nicht, er verlängerte nur die Störung.

---

# Teil C — Verify von Hand

Nach einem Rollout, oder wann immer die Frage „was läuft da eigentlich?" aufkommt:

```bash
cd $SUITE_STACK_DIR

# 1) Was ist gepinnt? (die einzige Zeile, die der Rollout anfasst)
grep '^SUITE_IMAGE=' .env

# 2) Was läuft, und ist es gesund?
docker compose ps

# 3) Welcher Commit antwortet? — der eigentliche Beleg
curl -s https://iuk-ue.de/api/health/portal
# {"status":"ok","module":"portal","revision":"<commit>"}

# 4) Gegenprobe am Container selbst, falls 3) abweicht (dann liegt es an Traefik)
docker compose exec -T suite wget -qO- http://127.0.0.1:3000/api/health/portal
```

Während eines Rollouts zeigt `docker compose ps` kurz **zwei** suite-Container
(`…-suite-1` und `…-suite-2`, die Nummer zählt weiter) — das ist die Übergabe. Danach
steht wieder genau einer da, nur eben mit höherer Nummer.

Der Wert aus 3) ist der volle Commit-SHA von `main`; `git log --oneline -1 origin/main`
ist die Gegenprobe.

---

# Teil D — Rollback

## D1. Automatisch

Scheitert Schritt 5, 6 oder 7, legt das Skript die ausgetauschten Stack-Dateien aus
`.rollout-vorher/` zurück (samt Merkliste) und setzt den vorherigen Digest.

- **Bei der Übergabe** (der Regelfall) entfernt es dann **nur den neuen Container** —
  der alte hat nie aufgehört zu antworten und wird nicht neu gestartet. Die übrigen
  Dienste zieht es auf die zurückgelegten Stack-Dateien zurück und prüft, dass der alte
  noch `healthy` ist. Im Protokoll steht
  `ROLLBACK: den neuen Container entfernen — der alte lief durchgehend weiter`.
- **Ohne Übergabe** (erster Rollout, `SUITE_DEPLOY_UEBERGABE=aus`) startet es den Stack
  mit dem alten Digest neu und wartet erneut auf `healthy`.

  Im Protokoll steht dann `ROLLBACK auf ghcr.io/rubenvitt/iuk-suite@sha256:…`.

In beiden Fällen ist der Job danach **rot** — das ist richtig: der Rollout ist
gescheitert, auch wenn der Server wieder läuft.

## D2. Von Hand

Der Rollback ist derselbe Handgriff wie der Rollout — eine Zeile:

```bash
cd $SUITE_STACK_DIR
grep '^SUITE_IMAGE=' .env                    # was läuft gerade

# Vorherigen Digest finden: aus der Zusammenfassung des letzten Laufs (Feld „Rückweg"),
# sonst aus dem lokalen Bestand:
docker images --digests ghcr.io/rubenvitt/iuk-suite

# Die eine Zeile setzen …
sed -i 's|^SUITE_IMAGE=.*|SUITE_IMAGE=ghcr.io/rubenvitt/iuk-suite@sha256:<alt>|' .env
# … und anwenden:
docker compose up -d && docker compose ps
curl -s https://iuk-ue.de/api/health/portal   # Revision muss der alte Commit sein
```

> ⚠️ **Der Image-Rollback holt keine Daten zurück.** Migrationen laufen beim Boot nur
> vorwärts. Hat der zurückgerollte Stand ein Schema geändert, ist der Rückweg die
> Sicherung aus Schritt 4 — nicht diese Zeile. Deshalb A4.

**Mit Versionsnummer statt Digest** — seit der Versionierung trägt jedes main-Image
zusätzlich das Tag `:X.Y.Z` (`docs/runbooks/versionierung.md`, Teil D). Dann geht der
Rollback über das Skript selbst, mit allen seinen Prüfungen:

```bash
git -C /pfad/zum/repo checkout v1.3.0     # die Stack-Dateien DIESES Standes (E2)
SUITE_STACK_DIR=$PWD SUITE_IMAGE_TAG=1.3.0 SUITE_REVISION_ERWARTET=<Commit zu v1.3.0> \
  /pfad/zum/repo/scripts/deploy.sh
```

> ⚠️ **Der Checkout muss auf dem Stand der Version stehen.** Seit DRK-509 legt das Skript
> die Stack-Dateien aus dem Repo ab, in dem es liegt — aus einem neueren Checkout käme
> eine `compose.yaml`, die nicht zum alten Image passt.

Die Zeile ganz zu **entfernen** ist ebenfalls gültig: dann greift wieder `:latest` aus
der `compose.yaml`. Das ist allerdings der Zustand, in dem ein späteres `up -d` von Hand
still den nächsten CI-Stand zieht — als Dauerzustand nicht gewollt.

---

# Teil E — Fehlerbilder

### E1 — Der Job steht auf „Waiting for a runner to pick up this job"

Der Runner ist offline oder trägt das Label nicht. `sudo ./svc.sh status` auf dem Server,
und in **Settings → Actions → Runners** muss er **Idle** sein und `iuk-suite-prod`
tragen. Ein Job wartet hier stundenlang, ohne rot zu werden — er meldet sich also nicht
von selbst.

### E2 — Stack-Dateien: Austausch und Abbruch in Schritt 1

**Der Normalfall braucht keinen Handgriff (seit DRK-509).** Fasst ein PR eine der drei
Dateien an — etwa weil ein neues Modul ein Volume braucht —, steht im Protokoll
„geändert im Repo — wird ausgetauscht" samt Diff, und Schritt 5 legt die neue Fassung ab.
Die alte liegt danach in `.rollout-vorher/`; scheitert der Rollout, kommt sie von dort
zurück.

**Woran der Rollout „von Hand" erkennt:** an der Merkliste `.rollout-stack.sha256` im
Stack-Verzeichnis. Sie trägt die Prüfsumme jeder Datei, so wie der letzte Rollout sie
abgelegt hat. Weicht eine Server-Datei vom Repo ab, gilt:

| Server-Datei | Folge |
|---|---|
| = Merkliste | nur das Repo hat sich bewegt → austauschen |
| ≠ Merkliste | **von Hand geändert** → Abbruch |
| keine Merkliste | noch nie über den Rollout abgelegt → Abbruch |
| fehlt, Merkliste kennt sie nicht | neu im Repo → ablegen |
| fehlt, Merkliste kennt sie | von Hand gelöscht → Abbruch |

Die Merkliste ist **nicht von Hand zu pflegen.** Sie entsteht von selbst beim ersten Lauf,
in dem alle vier Dateien identisch sind.

**Abbruch „VON HAND geändert" oder „noch keine Merkliste".** Folgenlos; Produktion läuft
weiter auf dem alten Stand. Der Diff steht im Protokoll (links Server, rechts Repo).
Ablauf: Repo-Datei übernehmen, dabei **jede `environment:`-Zeile, die nur die Server-Datei
hatte, in die `.env` retten** (A1), dann den `deploy`-Job des Laufs neu starten (**Re-run
failed jobs** — er fordert die Freigabe erneut an). Der nächste Lauf findet die Dateien
identisch vor und schreibt die Merkliste neu; ab da tauscht er wieder selbst aus.

**Abbruch „braucht Variablen, die in der Server-.env fehlen".** Schritt 1 löst die neue
`compose.yaml` vor dem Austausch gegen die Server-`.env` auf. Eine fehlende
Pflichtvariable (`${X:?…}`) lässt das scheitern; eine neue Variable **ohne** Vorbelegung
machte Compose still zu einem leeren Wert — beides bricht ab, und nichts ist angefasst.
Variablen, die schon in der laufenden Datei leer waren, zählen nicht. Abhilfe: Wert in die
`.env`, Job neu starten.

> ⚠️ **Ein nachgezogenes `backup-sidecar.sh` wirkt erst nach einem Austausch des
> Containers — der Rollout erledigt das selbst.** Der Dienst `backup` läuft als **ein**
> `sh`-Prozess über Wochen und hat seine Funktionen beim Start gelesen; `docker compose
> up -d` tauscht ihn aber nur aus, wenn sich Image oder Konfiguration geändert haben, und
> der Inhalt einer Datei hinter einem unveränderten Mount-Pfad ist beides nicht.
> **Schritt 8b** vergleicht deshalb die **ctime** beider Skripte mit der Startzeit des
> laufenden Containers und ruft bei Bedarf `docker compose up -d --force-recreate backup`.
> Bei **gleicher Sekunde** wird ausgetauscht: beide Zahlen sind auf Sekunden gerundet, und
> „kurz vor dem Start geschrieben" und „kurz danach" sind darin dasselbe Zahlenpaar — die
> Reihenfolge ist daraus nicht zu lesen, also wird in die billigere Richtung gefällt.
> Er steht bewusst hinter der Revisionsprüfung: dort ist der Rollout bewiesen, und ein
> Docker-Fehler am Backup-Dienst rollt ihn nicht zurück — er wird nur laut gemeldet.
> (`scripts/backup.sh` bräuchte das nicht — das startet der Sidecar je Lauf als eigenen
> Prozess. Geprüft werden trotzdem beide.) Wer die Datei **von Hand** nachzieht, ohne den
> Rollout zu fahren, holt den Austausch selbst nach — oder der Sidecar sichert bis zum
> nächsten Neustart nach dem alten Stand, ohne dass irgendwo etwas rot wird.

> ⚠️ **Und er wartet, bis der Dienst sich meldet — bei JEDEM Rollout, nicht nur wenn er
> ihn ausgetauscht hat.** Das ist keine Feinheit: Schritt 5 erneuert den Container selbst,
> sobald sich Image oder `.env` geändert haben — beim ersten Rollout dieses Features also
> immer —, und dann ist seine Startzeit jünger als beide Skripte, Schritt 8b tauscht
> nichts aus, und eine Warterei im Austausch-Zweig hätte ausgerechnet den frischesten
> Container nie geprüft.
>
> Ein `up -d` sagt „gestartet", nicht „läuft": der Sidecar holt seine Werkzeuge zur Laufzeit per `apk add`, und
> schweigt der Paketspiegel, bricht der Vorlauf ab — `restart: unless-stopped` macht
> daraus eine Neustartschleife, während `up -d` längst erfolgreich zurückgekehrt ist.
> Ohne konfigurierten `BACKUP_PING_URL` fiele das erst auf, wenn die Sicherung der
> nächsten Nacht fehlt. Schritt 8b fragt deshalb bis zu **120 Sekunden** lang den
> Healthcheck ab (`SUITE_BACKUP_GESUND_FRIST` setzt die Frist, `0` heißt: nur einmal
> nachsehen; ein Unsinnswert fällt laut auf 120 zurück, mehr als 3600 wird auf 3600
> gedeckelt — ein Rollout, der eine Stunde auf den Backup-Dienst wartet, hat seinen
> Zweck ohnehin verfehlt) und unterscheidet drei Ausgänge: *gesund* (still),
> *nach der Frist immer noch im Anlauf* (kann ein langsamer Paketspiegel sein und sich von selbst geben),
> *läuft nicht* — gestoppt, abgestürzt oder in der Neustartschleife (gibt sich nie von
> selbst). ⚠️ Gefragt wird mit `docker compose ps -q **-a**`: ohne das `-a` zeigt Compose
> nur LAUFENDE Container, ein abgestürzter Sidecar käme also als leere Antwort zurück und
> gälte als „gar nicht da". Bleibt die Antwort auch mit `-a` leer, gibt es wirklich keinen
> Container — auch das wird gemeldet, denn Schritt 1 hat die `compose.yaml` gegen das Repo
> geprüft und Schritt 5 den Stack hochgefahren. **Zurückgerollt wird
> in keinem der drei Fälle** — dieselbe Abwägung wie beim Austausch selbst.

> **Was NICHT der Ausweg ist: eine dauerhaft abweichende `compose.yaml` auf dem Server.**
> Der Vergleich ist byteweise — ein Host, der einen Wert anders braucht als die Vorlage,
> hätte damit entweder nie einen grünen Rollout oder, schlimmer, eine spätere Angleichung
> an die Vorlage, die seine Korrektur still herausreißt. Solche Werte gehören als
> **Variable mit Vorbelegung** in die `compose.yaml` und mit ihrem Wert in die `.env`;
> die Vorlage bleibt dann für alle gleich. Heute sind das `SUITE_IMAGE` und `SUITE_USER`
> (die gemeinsame gid von Suite und clamd — auf iuk-server `1001:101`, sonst scheitert
> jeder Virenscan mit „Permission denied" und `av_status='error'`, E10).
> **Wer einen neuen solchen Wert braucht, macht ihn zur Variablen — er trägt ihn nicht
> von Hand nach.** Der Satz „Zeile in die `.env` retten" weiter oben gilt nur für
> `environment:`-Einträge; ein Service-Schlüssel wie `user:` lässt sich so nicht retten.
>
> Warum die Stack-Dateien überhaupt zum Image passen müssen — und der Rollout sie deshalb
> mit ausrollt, statt sie liegen zu lassen: ein Image gegen eine alte
> `compose.yaml` ausgerollt gibt **keine klare Fehlermeldung**. Fehlt etwa der Mount
> `aufgaben_data`, schreibt das Modul seine Bildnachweise in das Container-Dateisystem,
> clamd findet sie nie, und sichtbar wird das Tage später als dauerhaft
> `scan_status: 'fehler'`. Fehlt eines der beiden Backup-Skripte, legt Docker an der
> Stelle ein leeres **Verzeichnis** an, der Dienst `backup` läuft in eine Neustartschleife — und
> weil er in **keine Richtung** ein `depends_on` hat, nimmt er die Suite dabei nicht mit.
> Sichtbar ist das nur in `docker compose ps`, nicht an der Anwendung.

### E3 — Schritt 2: „Das Tag :latest trägt Commit X, erwartet war Y"

Der häufigste Fall endet seit dem 2026-08-28 **grün** mit `ÜBERHOLT`: ein **neuerer**
main-Merge hat `:latest` überschrieben, während dieser Lauf auf seine Freigabe wartete.
Das Skript beweist das über die Git-Historie (`git merge-base --is-ancestor` — X muss
ein Nachfolger von Y sein), rollt nichts aus und überlässt den Rollout dem Lauf des
neueren Merges. Vorher war genau dieser Fall bei jeder Freigabe eines älteren Laufs ein
**roter** Abbruch (gemessen am 2026-08-28, Lauf 33179101270) — ein Fehlerbild ohne
Fehler, sichtbar als „nur der jeweils neueste Lauf wird grün".

**Mehrere Merges kurz nacheinander** (IDA-526): Die `deploy`-Jobs warten alle in einer
Schlange (`queue: max`), keiner verdrängt den anderen. Maßgeblich ist allein `:latest`, nicht
der Kopf von `main`: ausgerollt wird der neueste Stand, für den es ein Image gibt. Ist die CI
des neuesten Merges rot oder ändert er nur die Desktop-App, geht der davor live. Ein
Zwischenstand kann dabei kurz live sein, bis der nächste Lauf fertig ist.

Ist der Job **`rollout-fehlt`** rot, wurde ein `deploy` abgebrochen oder übersprungen, obwohl
das Image da ist: am selben Lauf `deploy` neu starten. Was live ist, zeigt `revision` unter
`https://iuk-ue.de/api/health/portal`.

Bricht der Job dagegen **rot** ab, war genau dieser Beweis nicht möglich. Ist Y neuer
als X, ist der `merge`-Job dieses Laufs nicht durchgelaufen (oder hat die Manifest-Liste
nicht getaggt) — dann dort ins Protokoll schauen, nicht auf den Server. Trägt das Tag
gar keinen vollen Commit-SHA, wurde das Image außerhalb der Pipeline gebaut (siehe E4).

### E4 — Abbruch in Schritt 2: „ENV SUITE_REVISION ist leer"

Das Image trägt das richtige Label, aber nicht die Variable: im `build`-Job fehlt
`--build-arg SUITE_REVISION`, oder das `ARG`/`ENV`-Paar am Ende des `Dockerfile` ist
verschwunden. `scripts/deploy.test.ts` fängt beides in der CI ab — steht dieser Abbruch
trotzdem da, wurde am Image außerhalb der Pipeline gebaut.

### E5 — Rollback nach Schritt 6: nicht `healthy` geworden

**Die erste Auskunft steht schon im Job-Log.** Vor dem Rollback schreibt `deploy.sh` einen
„Auszug für die Fehlersuche" ins Protokoll: `docker compose ps -a` und die letzten 80
Zeilen des gescheiterten Suite-Containers — vorher, weil der Rollback den Container und
damit sein Log entfernt. Bei der Übergabe ist das ausdrücklich nur das Log des **neuen**
Containers (`docker logs <id>`): der alte lief daneben mit Verkehr, sein Log gehört nicht
ins Protokoll. Ohne Übergabe folgt, wenn auch der Rollback nicht gesund wird, ein zweiter
Auszug vom alten Stand. Jeder Wert aus der Server-`.env` (ab 8 Zeichen, außer `SUITE_IMAGE`) und
jede Zugangsangabe in einer URL steht darin als `***`, denn das Protokoll ist öffentlich;
Variablennamen bleiben lesbar. Ein ausgeschriebener Hostname aus `SUITE_HOST_*` ist
deshalb nur am Server zu sehen. Nach Schritt 7 (E6) gibt es bewusst keinen Auszug: der
Container war da schon öffentlich erreichbar, sein Log kann Nutzerdaten tragen.

**Erster Blick ist `docker compose ps -a`.** Bis INFRA-25 wartete die Suite per
`depends_on: service_healthy` auf den eigenen clamav-Sidecar; seitdem hängt ihr Start
nicht mehr an clamd. Startet der Container gar nicht, fehlt meist das externe Netz
`clamav` („network clamav declared as external, but could not be found"): dann läuft der
gemeinsame clamav-Stack des Servers nicht (Komodo, Stack `clamav`).

```bash
docker compose ps -a
docker network inspect clamav >/dev/null && echo "Netz clamav da"
docker compose logs suite | tail -40
```

Zweiter Verdacht: eine **ungültige Host-Konfiguration**. Der
Container bleibt dann `running`, antwortet aber auf nichts — `restart: unless-stopped`
greift nicht, weil der Prozess nicht endet. Nach außen sind das 502er:

```bash
docker compose logs suite | grep -A5 'Ungültige Host-Konfiguration'
```

Das ist ein `.env`-Fehler, kein Image-Fehler — der automatische Rollback bringt den alten
Stand zurück, aber der nächste Rollout scheitert genauso, bis die `.env` stimmt.

### E6 — Rollback nach Schritt 7: „meldet Commit A, erwartet war B"

Der Container ist gesund, trägt aber den falschen Stand. Geprüft wird gezielt der
**neue** Container (`docker exec <id>`), nicht „irgendeiner" — bei der Übergabe laufen
zwei, und `docker compose exec suite` könnte den alten treffen. Praktisch bedeutet die
Meldung, dass der neue Container nicht mit dem gepinnten Image erzeugt wurde (Pin nicht
angekommen, Compose hat keine Änderung gesehen). Er war schon healthy und hatte darum
Verkehr; der Rückweg stoppt ihn mit derselben Gnadenfrist wie sonst den alten.
Gegenprobe:

```bash
grep '^SUITE_IMAGE=' .env
docker compose config | grep 'image:'
docker inspect -f '{{ .Image }}' "$(docker compose ps -q suite)"
```

### E7 — Warnung in Schritt 8: intern richtig, öffentlich falsch oder keine Antwort

Der Rollout ist **erfolgreich** (Schritt 7 ist der Beweis), der Weg von außen aber nicht.
Drei Ursachen in dieser Reihenfolge:

1. **Traefik hat den neuen Container nicht übernommen** — `docker logs <traefik>` und
   prüfen, ob der Router `iuk-suite` noch auf den alten Container zeigt.
2. **Der Server erreicht seine eigene öffentliche Domain nicht** (Hairpin-NAT/Split-DNS).
   Dann ist die Warnung eine Eigenschaft des Netzes und kein Befund; entweder eine
   interne URL in `SUITE_HEALTH_URL` eintragen oder sie auf `aus` setzen.
3. **TLS/Cloudflare** davor.

### E8 — „Rollback ebenfalls nicht gesund geworden" / „der alte Container ist nicht healthy"

Die eine Meldung, die keinen Aufschub verträgt: weder der neue noch der alte Stand läuft.
Das ist dann kein Image-Problem mehr — Reihenfolge wie in E5. Die
Stack-Dateien hat der Rollback bereits aus `.rollout-vorher/` zurückgelegt; der älteste
bekannte Zustand ist die `compose.yaml.bak-<datum>` aus A1 plus der zuletzt bekannte
Digest.

Bei der Übergabe heißt die Meldung „UND DER ALTE CONTAINER IST NICHT HEALTHY": der alte
wurde nicht angefasst, war also vermutlich schon vor dem Rollout krank. Einen Log-Auszug
gibt es dann bewusst nicht (er hatte Verkehr) — `docker compose logs suite` am Server.

### E9 — Warnung in Schritt 7b: alter Container nicht gestoppt oder nicht entfernt

Der Rollout ist **erfolgreich**, der neue Container ist bewiesen und bedient die Suite.
Übrig ist ein alter Container, den `docker stop`/`docker rm` nicht losgeworden ist; die
Warnung nennt seine ID. Läuft er noch, bekommt er weiter Verkehr — mit dem **alten**
Stand. Von Hand:

```bash
docker compose ps -a suite          # welche stehen da? der neue hat die höchste Nummer
docker stop --time 30 <alte-id> && docker rm <alte-id>
```

Kein `docker compose up -d --scale suite=1` solange zwei laufen: welchen Compose dabei
entfernt, entscheidet Compose, nicht der Betreiber.

### E10 — Scans enden in `error`: clamd erreicht die Dateien nicht

Seit INFRA-25 hat die Suite keinen eigenen clamav-Sidecar mehr. clamd ist der gemeinsame
Stack `clamav` des Servers (Repo iuk-server, `stacks/clamav`, Komodo): er legt das interne
Netz `clamav` an, dem `suite` beitritt, und mountet `files_data`, `aufgaben_data` und
`kommplan_scan` lesend unter denselben Pfaden wie die Suite. Gescannt wird per `zSCAN` mit
einem **Pfad**, clamd liest die Datei also selbst, als sein eigener Nutzer.

Damit das geht, müssen Suite-Prozess und clamd eine Gruppe teilen: Blobs sind 0640,
Ablagen 0750. `SUITE_USER` in der `.env` trägt deshalb clamds gid — im Image
`clamav/clamav` (alpine) ist clamd `100:101`, also `SUITE_USER=1001:101`. Passt die Gruppe
nicht, meldet `docker logs clamav` „File path check failure: Permission denied“, und die
App setzt nach `FILES_AV_VERSUCHE` Versuchen `av_status='error'` (fail-closed).

```bash
grep '^SUITE_USER=' .env
docker exec clamav id clamav                         # uid/gid von clamd
sudo find /data/iuk-suite/volumes/{files_data,aufgaben_data,kommplan_scan} \
  ! -group 101 | head                                # leer = alles umgruppiert
```

**Wechsel der gid** (neues clamd-Image, oder der Umstieg vom Sidecar am INFRA-25-Rollout):
neue Dateien bekommen die Gruppe erst, wenn der Container mit dem neuen `SUITE_USER` läuft,
vorhandene Blobs und Ablagen behalten die alte. Also: `SUITE_USER` in der `.env` setzen, den
Rollout freigeben und **erst wenn er grün ist** umgruppieren (bei der Übergabe schreibt der
alte Container bis zum Schluss mit der alten Gruppe):

```bash
sudo chgrp -R 101 /data/iuk-suite/volumes/{files_data,aufgaben_data,kommplan_scan}
```

Nicht vorher: scheitert der Rollout, läuft der alte Stand mit dem alten clamd weiter und
bräuchte die alte Gruppe. In dem Fall nur `SUITE_USER` in der `.env` zurücksetzen. Zwischen
grünem Rollout und `chgrp` können Scans in vorhandenen Ablagen auf `error` laufen.

Die Modi (0640/0750) bleiben, die uid 1001 auch. Ein Scan, der im Übergang auf `error`
gelaufen ist, bleibt so stehen: bei `files` über die Wiederholung in der Verwaltung
nachholen (`avWiederholenAction`).

---

# Teil F — Abschalten

**Vorübergehend, ohne Codeänderung:** die Repository-Variable `SUITE_STACK_DIR` löschen.
Der `deploy`-Job wird ab dem nächsten Lauf **übersprungen**; alles andere bleibt.

**Nur die Übergabe abschalten:** Repository-Variable `SUITE_DEPLOY_UEBERGABE=aus`
(A4). Der Rollout läuft dann wieder mit `docker compose up -d` und kurzer Lücke.

**Nur pausieren:** die Freigabe im Environment einfach nicht erteilen — der Lauf wartet
30 Tage und läuft dann ab.

**Dauerhaft:** zusätzlich den Runner-Dienst stoppen und die Registrierung entfernen —
sonst steht eine Maschine mit Docker-Socket weiter an einem öffentlichen Repo:

```bash
cd ~<runner-nutzer>/actions-runner
sudo ./svc.sh stop && sudo ./svc.sh uninstall
sudo -u <runner-nutzer> ./config.sh remove --token <Token von der Runner-Seite>
```

---

## Was in diesem Runbook NICHT vorkommt

- **Kein Domain-Umschwenk, kein Modul-Cutover.** Dafür gilt weiter `Teil C` in
  `suite-update-webfinger.md` — eine `.env`-Zeile plus `docker compose up -d`.
- **Keine automatische Übernahme der `.env`, und keine einer von Hand geänderten
  Stack-Datei.** Siehe E2.
- **Keine Rücknahme von Migrationen.** Siehe A4 und D2.
- **Kein zweiter Weg auf den Server.** Kein SSH-Zugang aus der Action, kein PAT auf der
  Platte, kein Portainer-Webhook — die Alternativen aus der Entscheidung vom 16.08.2026
  sind bewusst nicht zusätzlich eingerichtet.
