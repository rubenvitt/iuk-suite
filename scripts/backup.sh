#!/usr/bin/env bash
# Konsistenter SQLite-Backup je Modul + tar, lokal, rotiert — der KERN der Sicherung.
# Läuft im Dienst `backup` des Compose-Stacks; benötigt sqlite3, tar + rsync.
#
# ⚠️ WER DIESES SKRIPT RUFT, HAT SICH GEÄNDERT (DRK-185) — WAS ES TUT, NICHT. Bis dahin
# war es ein Host-Cron, also ein Schutz, der daran hing, dass jemand ihn auf dem Server
# eingerichtet hatte und er dort auch blieb; im Compose-Stack war davon nichts zu sehen.
# Heute ruft `scripts/backup-sidecar.sh` es aus dem Dienst `backup`. DORT stehen auch die
# drei Dinge, die hier bewusst NICHT stehen: der Zeitgeber, das externe Ziel (rclone) und
# die Rückmeldung bei Fehlschlag.
#
# Diese Datei bleibt damit, was sie war — ein Lauf, ein Tarball, exit 0 oder exit 1 — und
# genau deshalb ist sie weiterhin von Hand aufrufbar. Die letzte Zeile ihrer Ausgabe
# (`backup: wrote <pfad>`) ist ein VERTRAG: der Sidecar liest daraus, was er auslagern
# soll, und wertet ihr Fehlen als Fehlschlag.
set -euo pipefail

DATA_DIR="${DATA_DIR:-/data}"
BACKUP_DIR="${BACKUP_DIR:-$DATA_DIR/backups}"
# BACKUP_KEEP multipliziert ab dem Modul `files` die BLOB-Menge, nicht mehr nur ein
# paar hundert kB DBs: 7 Generationen sind 7x die Ablage. Wer hier hochgeht, prueft
# den freien Platz — ein vollgelaufenes Ziel laesst das Backup genau dann scheitern,
# wenn man es braucht.
# ⚠️ Fuehrende Nullen sind in Shell-Arithmetik OKTAL: `08` bricht die Rotation unten mit
# einem Syntaxfehler ab, `010` rechnet still 8 statt 10. Beide unter dash gemessen.
KEEP="${BACKUP_KEEP:-7}"
while [ "${#KEEP}" -gt 1 ] && [ "${KEEP#0}" != "$KEEP" ]; do KEEP="${KEEP#0}"; done

# Der Ort der files-Blobs ist eine EIGENE Variable und nicht fest `$DATA_DIR/files`:
# liegen die Blobs im eigenen benannten Volume, ist `$DATA_DIR/files` host-seitig ein
# LEERER Mountpunkt — das tar sicherte nichts und meldete Erfolg. Der Rueckfall gilt
# fuer die Lage ohne eigenen Mount (Dev, und der Zustand vor der Compose-Aenderung).
#   Benanntes Volume (Vorgabe): BLOB_DIR=/var/lib/docker/volumes/files_data/_data
#   Bind-Mount:                 BLOB_DIR=/srv/iuk-suite/files
BLOB_DIR="${BLOB_DIR:-$DATA_DIR/files}"

# Die Bildnachweise des Moduls `aufgaben` (DRK-365) — dieselbe Lage wie bei `files`
# direkt darueber: eigenes benanntes Volume `aufgaben_data`, host-seitig also ein LEERER
# Mountpunkt unter `$DATA_DIR/aufgaben`. Im Dienst `backup` stimmt die Vorgabe von selbst
# (`aufgaben_data:/data/aufgaben:ro`); von Hand muss sie auf das Volume zeigen:
#   Benanntes Volume (Vorgabe): AUFGABEN_DIR=/var/lib/docker/volumes/aufgaben_data/_data
# BEWUSST eine zweite Variable und keine Liste von Blob-Verzeichnissen: was „vollstaendig"
# heisst, ist je Modul eine eigene Abfrage (unten beim Riegel), eine Liste spart also nur
# die eine Zeile hier und verschoebe die Modulkenntnis in ein Zuordnungsformat.
AUFGABEN_DIR="${AUFGABEN_DIR:-$DATA_DIR/aufgaben}"

# DBs einsammeln. nullglob NUR hier, danach sofort wieder aus — sonst leakt es in
# das Rotations-Glob unten und ein leerer Match würde dort zum CWD-Listing/rm.
shopt -s nullglob
dbs=("$DATA_DIR"/*.db)
shopt -u nullglob

# Keine DB = mit hoher Wahrscheinlichkeit falsch konfiguriertes DATA_DIR
# (Tippfehler, ungemountetes Volume). Hart abbrechen statt ein leeres Tarball zu
# schreiben und Erfolg zu melden — Cron soll das sehen.
if [ "${#dbs[@]}" -eq 0 ]; then
  echo "backup: no *.db in $DATA_DIR — aborting (misconfigured DATA_DIR?)" >&2
  exit 1
fi

# ⚠️ DER ZEITSTEMPEL IST DER NAME DER GENERATION — UND ER IST NUR SEKUNDENGENAU.
# Zwei Laeufe, die NACHEINANDER in derselben Sekunde stempeln, bekommen denselben Namen,
# und `tar -czf` legt nicht daneben, sondern DARUEBER. GEMESSEN mit zwei unmittelbar
# aufeinanderfolgenden Laeufen: beide meldeten `backup: wrote …T223946.tar.gz`, beide
# exit 0 — im Ziel lag EIN Tarball. Die Sperre im Sidecar verhindert das NICHT: sie
# serialisiert, und genau die Serialisierung erzeugt den Fall (ein Lauf endet, der
# naechste beginnt in derselben Sekunde). Am externen Ziel wiederholt er sich, weil dort
# derselbe Name hochgeladen wird.
#
# Zwei Schaeden, der zweite ist der teurere: die Aufbewahrungstiefe schrumpft still um
# eine Generation, obwohl zweimal Erfolg gemeldet wurde — und faellt der zweite Lauf
# mitten im `tar` aus (SIGKILL am Ende von `stop_grace_period`), steht an der Stelle
# einer GUTEN Generation ein abgeschnittenes Archiv.
#
# ABHILFE IST WARTEN, NICHT ANHAENGEN. Ein Namenszusatz (`…T223946-2.tar.gz`) faellt aus
# dem Muster, mit dem der Sidecar am externen Ziel die eigenen Sicherungen erkennt
# (TARBALL_MUSTER) — er wuerde dort als fremd gewarnt und nie mehr wegrotiert. Eine
# Sekunde zu warten kostet eine Sekunde und laesst Namensform und Sortierung
# (lexikografisch = chronologisch, worauf die Rotation beruht) unangetastet.
#
# ⚠️ UND DER ANSPRUCH AUF DEN NAMEN IST DAS `mkdir` SELBST, OHNE `-p` (DRK-416). Pruefen
# und danach `mkdir -p` waren zwei Schritte, und `-p` gelingt auch fuer ein Verzeichnis,
# das es schon gibt: zwei Laeufe derselben Sekunde (Uebernahme einer fuer verwaist
# gehaltenen Sperre im Sidecar) kamen beide durch, schrieben ihre Kopien in DASSELBE
# Verzeichnis, und das `rm -rf` des einen raeumte es unter dem `tar` des anderen weg.
# Ein nacktes `mkdir` gelingt genau einem — dasselbe Muster wie die Sperre des Sidecars.
# Das Archiv wird danach NOCH EINMAL geprueft: zwischen der ersten Pruefung und unserem
# `mkdir` kann ein Lauf mit demselben Stempel fertig geworden sein. Weil er erst
# umbenennt und dann sein Verzeichnis abraeumt, steht sein Archiv dann schon da.
mkdir -p "$BACKUP_DIR"
stamp="$(date +%Y%m%dT%H%M%S)"
versuche=0
while :; do
  if [ ! -e "$BACKUP_DIR/$stamp.tar.gz" ]; then
    if mkdir "$BACKUP_DIR/$stamp" 2>/dev/null; then
      [ -e "$BACKUP_DIR/$stamp.tar.gz" ] || break
      rmdir "$BACKUP_DIR/$stamp"
    elif [ ! -e "$BACKUP_DIR/$stamp" ]; then
      # Gescheitert, obwohl nichts im Weg steht: Rechte oder ein volles Volume. Warten
      # aendert daran nichts, und „steht die Uhr?" waere die falsche Diagnose.
      echo "backup: $BACKUP_DIR/$stamp laesst sich nicht anlegen — aborting" >&2
      exit 1
    fi
  fi
  # Nach zwei Runden MUSS die Sekunde gewechselt haben; tut sie es nicht, steht die Uhr.
  # Dann ist Abbrechen richtig: stilles Ueberschreiben waere der Schaden, den es zu
  # verhindern gilt.
  versuche=$((versuche + 1))
  if [ "$versuche" -gt 5 ]; then
    echo "backup: $BACKUP_DIR/$stamp.tar.gz belegt, Zeitstempel wechselt nicht — aborting (steht die Uhr?)" >&2
    exit 1
  fi
  sleep 1
  stamp="$(date +%Y%m%dT%H%M%S)"
done
work="$BACKUP_DIR/$stamp"

# ⚠️ WER SCHEITERT, RAEUMT SEINEN EIGENEN REST WEG (DRK-476). Ein Abbruch mitten in der
# Arbeit liess `$work` und `$work.tar.gz.part` liegen, und weil beide bewusst nicht als
# Generation zaehlen, erfasste sie auch keine Rotation: jeder Abbruch kostete bis zu zwei
# Kopien des Datenbestands, fuer immer. Der teuerste Fall ist ausgerechnet der haeufigste:
# ein volles Volume laesst `tar` unter `set -e` scheitern, und der Rest haelt es voll.
#
# Die Falle fasst NUR den Stempel an, den DIESER Lauf oben per exklusivem `mkdir`
# beansprucht hat — nie `$work.tar.gz`, und nach dem regulaeren Abraeumen gar nichts
# mehr (`eigener_rest` wird dort geleert). TERM, INT und HUP laufen ueber `exit`, damit
# auch sie die EXIT-Falle ausloesen; bash wartet dafuer das laufende Kind (`tar`, `rsync`)
# ab, und es gibt keinen Wettlauf zwischen Aufraeumen und Weiterschreiben.
# SIGKILL erreicht keine Falle — solche Reste raeumt der Sidecar unter seiner Sperre
# (`reste_aufraeumen` in `scripts/backup-sidecar.sh`).
eigener_rest="$work"
rest_aufraeumen() {
  [ -n "$eigener_rest" ] || return 0
  rm -rf "$eigener_rest" "$eigener_rest.tar.gz.part" 2>/dev/null || true
}
trap rest_aufraeumen EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

for db in "${dbs[@]}"; do
  sqlite3 "$db" ".backup '$work/$(basename "$db")'"
done

# Die Blobs wandern VOR dem einen tar in das Arbeitsverzeichnis. Ein `tar -rf` an das
# gzip-Archiv unten ist unmoeglich ("Cannot append to compressed archive") und braeche
# unter `set -euo pipefail` den GANZEN Lauf ab, auch fuer portal, qr und feedback.
# rsync und nicht `cp -al`: Hardlinks scheitern ueber eine Dateisystemgrenze, und
# BLOB_DIR liegt je nach Betriebsart in einem anderen Volume-Root als DATA_DIR.
# `*.part` sind halbe Uploads und gehoeren nicht ins Backup.
# Konsistenz ohne Freeze reicht hier, und der Grund ist nicht offensichtlich: eine
# Blob-Datei entsteht ausschliesslich per atomarem rename und wird danach NIE
# veraendert. Das rsync liefert deshalb je Datei einen konsistenten Stand; es kann nur
# Dateien VERPASSEN, die waehrend des Laufs entstehen — derselbe Vorbehalt wie bei
# jedem inkrementellen Backup. Existiert das Verzeichnis nicht (vor dem ersten
# Upload), ist das kein Fehler; ein nacktes rsync naehme hier alles mit.
if [ -d "$BLOB_DIR" ]; then
  rsync -a --exclude='*.part' "$BLOB_DIR/" "$work/files/"
fi
# Die Bildnachweise von `aufgaben`, nach `$work/aufgaben/` — dieselbe Begruendung wie
# oben, mit einem Unterschied: das Modul schreibt jeden Blob in EINEM Zug und ohne
# Zwischendatei (`aufgaben/_lib/ablage.ts`, `legeNachweisAb`), es gibt also kein `*.part`
# auszuschliessen. Und die Reihenfolge traegt die Konsistenz: der Blob liegt, BEVOR seine
# Zeile in `dateien` entsteht, und die DB-Kopie oben ist aelter als dieses rsync — jede
# Zeile der Kopie hat ihren Blob also schon, wenn hier kopiert wird.
if [ -d "$AUFGABEN_DIR" ]; then
  rsync -a "$AUFGABEN_DIR/" "$work/aufgaben/"
fi
# Die Maengelfotos von `lagerbuch` (IDA-298) und `wartung` (IDA-312), IDA-336. Anders als
# `files` und `aufgaben` liegen sie in KEINEM eigenen Volume, sondern unter `$DATA_DIR`
# selbst (`lagerbuch/_lib/maengel/fotos.ts`, `wartung/_lib/fotos.ts`) — deshalb keine
# eigene Variable und kein eigener Mount: wo die *.db liegen, liegen auch sie. Gesichert
# wurden sie trotzdem nie, weil das `tar` nur `$work` packt und nicht `$DATA_DIR`.
# Beide Module schreiben erst `<ziel>.<pid>.tmp` und benennen dann um; eine Zwischendatei
# ist ein halbes Bild und gehoert nicht ins Backup. Das `mkdir -p` ist Pflicht: rsync legt
# nur die letzte Stufe des Ziels an, `$work/lagerbuch/` gibt es sonst nicht. Die Reihenfolge traegt wie bei
# `aufgaben`: das Foto liegt, BEVOR seine Zeile entsteht.
if [ -d "$DATA_DIR/lagerbuch/maengel" ]; then
  mkdir -p "$work/lagerbuch"
  rsync -a --exclude='*.tmp' "$DATA_DIR/lagerbuch/maengel/" "$work/lagerbuch/maengel/"
fi
if [ -d "$DATA_DIR/wartung/maengel" ]; then
  mkdir -p "$work/wartung"
  rsync -a --exclude='*.tmp' "$DATA_DIR/wartung/maengel/" "$work/wartung/maengel/"
fi
# Die Fotos der Fahrzeugmeldungen und ihrer Ergaenzungen (IDA-490, `fahrzeuge/_lib/technik/fotos.ts`): dasselbe Muster.
for art in meldungen ergaenzungen; do
  if [ -d "$DATA_DIR/fahrzeuge/$art" ]; then
    mkdir -p "$work/fahrzeuge"
    rsync -a --exclude='*.tmp' "$DATA_DIR/fahrzeuge/$art/" "$work/fahrzeuge/$art/"
  fi
done
# Die Unterlagen am Geraet (IDA-300, `wartung/_lib/unterlagen.ts`): dasselbe Muster, Datei vor Zeile; halbe Uploads (`eingang/`, IDA-438) nicht.
if [ -d "$DATA_DIR/wartung/unterlagen" ]; then
  mkdir -p "$work/wartung"
  rsync -a --exclude='*.tmp' --exclude='eingang/' "$DATA_DIR/wartung/unterlagen/" "$work/wartung/unterlagen/"
fi

# Der stille Fall: vollstaendige Zeilen in der DB, aber kein einziger Blob kopiert
# (falsch belegtes BLOB_DIR, leerer Mountpunkt). Dieselbe Linie wie der Abbruch oben
# bei "keine *.db gefunden": kein unbrauchbares Tarball schreiben und Erfolg melden.
# Gelesen wird die KOPIE in $work, nie die laufende DB — und gezaehlt wird ebenfalls in
# $work, weil erst das den Erfolg des rsync belegt und nicht bloss die Quelle.
# Die Bedingung auf -f und das `|| echo 0` sind Pflicht, nicht Vorsicht: vor dem ersten
# files-Deploy gibt es weder die Datei noch die Tabelle, und eine nackte Abfrage naehme
# unter pipefail das Backup der anderen drei Module mit.
if [ -f "$work/files.db" ]; then
  # BEIDE Tabellen, und bewusst in ZWEI Abfragen: das Modul hat zwei Richtungen,
  # und ein Bestand, der nur aus Inbox-Uploads besteht, ist derselbe stille Fall
  # wie einer nur aus Freigaben (gemessen: leere share_files + eine vollstaendige
  # Zeile in inbox_files + leeres $DATA_DIR/files ergaben exit 0 und ein Tarball
  # mit leerem files/). Eine kombinierte Abfrage waere kuerzer, faellt aber ganz
  # aus, sobald EINE der Tabellen fehlt — und genau das ist der Zustand vor dem
  # ersten files-Deploy, in dem das Backup der anderen drei Module weiterlaufen
  # muss. Deshalb je ein `|| echo 0`.
  zeilen_share="$(sqlite3 "$work/files.db" \
    "select count(*) from share_files where bytes_vollstaendig_at is not null" \
    2>/dev/null || echo 0)"
  zeilen_inbox="$(sqlite3 "$work/files.db" \
    "select count(*) from inbox_files where bytes_vollstaendig_at is not null" \
    2>/dev/null || echo 0)"
  [ -n "$zeilen_share" ] || zeilen_share=0
  [ -n "$zeilen_inbox" ] || zeilen_inbox=0
  zeilen=$((zeilen_share + zeilen_inbox))
  blobs=0
  if [ -d "$work/files" ]; then
    blobs="$(find "$work/files" -type f | wc -l | tr -d ' ')"
  fi
  if [ "$zeilen" -gt 0 ] && [ "$blobs" -eq 0 ]; then
    echo "backup: $zeilen complete rows in files.db but no blobs from $BLOB_DIR — aborting" >&2
    # Das halbe Arbeitsverzeichnis abraeumen: die Rotation unten fasst nur *.tar.gz an,
    # ein Rest bliebe also bei jedem Cron-Lauf liegen und saehe wie ein Backup aus.
    rm -rf "$work"
    exit 1
  fi
fi

# Derselbe stille Fall fuer `aufgaben` (DRK-365): Zeilen in `dateien`, aber kein einziger
# Bildnachweis kopiert (leerer Mountpunkt, falsch belegtes AUFGABEN_DIR). Jede Zeile gilt
# als vollstaendig — eine Spalte wie `bytes_vollstaendig_at` braucht das Modul nicht, weil
# der Blob fertig geschrieben ist, bevor die Zeile entsteht (siehe beim rsync oben).
# `|| echo 0` aus demselben Grund wie bei `files`: vor der ersten Migration fehlt die
# Tabelle, und das Backup der anderen Module muss trotzdem laufen.
if [ -f "$work/aufgaben.db" ]; then
  zeilen_aufgaben="$(sqlite3 "$work/aufgaben.db" "select count(*) from dateien" \
    2>/dev/null || echo 0)"
  [ -n "$zeilen_aufgaben" ] || zeilen_aufgaben=0
  blobs_aufgaben=0
  if [ -d "$work/aufgaben" ]; then
    blobs_aufgaben="$(find "$work/aufgaben" -type f | wc -l | tr -d ' ')"
  fi
  if [ "$zeilen_aufgaben" -gt 0 ] && [ "$blobs_aufgaben" -eq 0 ]; then
    echo "backup: $zeilen_aufgaben rows in aufgaben.db (dateien) but no blobs from $AUFGABEN_DIR — aborting" >&2
    rm -rf "$work"
    exit 1
  fi
fi

# Derselbe stille Fall fuer die Maengelfotos (IDA-336): Meldungen mit Foto in der DB-Kopie,
# aber kein einziges Bild kopiert. Gezaehlt wird je Modul in SEINER Spalte — `lagerbuch`
# fuehrt die Anzahl (`maengel.fotos`), `wartung` ein Ja/Nein (`mangel.foto`). Ein Foto wird
# nie geloescht, solange seine Zeile steht; Fotos OHNE Zeile (ein geloeschtes Geraet nimmt
# seine Maengel per Kaskade mit) sind harmlos und werden einfach mitgesichert.
# `|| echo 0` wie oben: vor der Migration fehlt die Tabelle.
for modul in lagerbuch wartung; do
  [ -f "$work/$modul.db" ] || continue
  case "$modul" in
    lagerbuch) abfrage="select count(*) from maengel where fotos > 0" ;;
    wartung) abfrage="select count(*) from mangel where foto = 1" ;;
  esac
  zeilen_fotos="$(sqlite3 "$work/$modul.db" "$abfrage" 2>/dev/null || echo 0)"
  [ -n "$zeilen_fotos" ] || zeilen_fotos=0
  bilder=0
  if [ -d "$work/$modul/maengel" ]; then
    bilder="$(find "$work/$modul/maengel" -type f | wc -l | tr -d ' ')"
  fi
  if [ "$zeilen_fotos" -gt 0 ] && [ "$bilder" -eq 0 ]; then
    echo "backup: $zeilen_fotos rows with photo in $modul.db but no photos from $DATA_DIR/$modul/maengel — aborting" >&2
    rm -rf "$work"
    exit 1
  fi
done

# Und fuer die Unterlagen am Geraet (IDA-300): Zeilen in `unterlage`, aber keine Datei
# kopiert. Jede Zeile hat ihre Datei, weil die Datei vor der Zeile entsteht.
if [ -f "$work/wartung.db" ]; then
  zeilen_unterlagen="$(sqlite3 "$work/wartung.db" "select count(*) from unterlage" \
    2>/dev/null || echo 0)"
  [ -n "$zeilen_unterlagen" ] || zeilen_unterlagen=0
  unterlagen=0
  if [ -d "$work/wartung/unterlagen" ]; then
    unterlagen="$(find "$work/wartung/unterlagen" -type f | wc -l | tr -d ' ')"
  fi
  if [ "$zeilen_unterlagen" -gt 0 ] && [ "$unterlagen" -eq 0 ]; then
    echo "backup: $zeilen_unterlagen rows in wartung.db (unterlage) but no files from $DATA_DIR/wartung/unterlagen — aborting" >&2
    rm -rf "$work"
    exit 1
  fi
fi

# ⚠️ GEPACKT WIRD UNTER EINEM NAMEN, DER NICHT ALS GENERATION ZAEHLT (DRK-416). `tar`
# schrieb frueher direkt auf `$stamp.tar.gz`, und ein WACHSENDES Archiv passt auf das
# Muster, mit dem lokal wie am Ziel gezaehlt wird (TARBALL_MUSTER im Sidecar, `*.tar.gz`
# in der Rotation unten): das eines fremden, ueberholten Laufs besetzte einen der
# KEEP-Plaetze, und die naechste FERTIGE Generation fiel dafuer. Und ein Lauf, der mitten
# im Packen ausfaellt (SIGKILL am Ende von `stop_grace_period`), hinterliess ein
# abgeschnittenes Archiv unter einem gueltigen Namen. `.part` endet nicht auf `.tar.gz`;
# ein zaehlbarer Name entsteht erst mit dem `mv`, und das ist im selben Verzeichnis ein
# atomares rename. Erst umbenennen, DANN das Arbeitsverzeichnis abraeumen — so steht in
# jedem Augenblick eines von beiden, und die Pruefung oben sieht den Namen belegt.
# Ein `.part` ohne laufenden Lauf ist ein Rest eines abgebrochenen und darf weg.
tar -czf "$work.tar.gz.part" -C "$BACKUP_DIR" "$stamp"
mv -f "$work.tar.gz.part" "$work.tar.gz"
rm -rf "$work"
# Ab hier gibt es nichts Halbes mehr, und die Falle fasst nichts mehr an.
eigener_rest=""

# Rotation: nur die neuesten $KEEP Tarballs behalten. Wir haben gerade eines
# geschrieben, das Glob matcht also >=1; mit nullglob AUS bleibt ein (hier
# unmöglicher) Leermatch literal und ls scheitert harmlos, statt das CWD zu listen.
#
# ⚠️ ABSCHALTBAR, WEIL DIESES SKRIPT NICHT WISSEN KANN, OB ES NOCH ZUSTÄNDIG IST.
# Ein Aufruf von Hand oder aus dem alten Host-Cron soll wie bisher rotieren, deshalb
# ist 1 die Vorgabe. Der Sidecar dagegen setzt 0 und rotiert SELBST — nach seiner
# Prüfung, ob die Sperre noch ihm gehört. Der Grund ist gemessen: hält die Maschine
# mitten im Lauf lange genug an, übernimmt ein zweiter Lauf, legt seine Generation ab
# — und der wiedererwachte erste löscht sie hier, bevor der Sidecar ihn stoppen kann.
# Mit BACKUP_KEEP=1 nachgestellt: die Generation des Nachfolgers war weg.
if [ "${BACKUP_ROTATE:-1}" = "1" ]; then
  ls -1t "$BACKUP_DIR"/*.tar.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f
fi

echo "backup: wrote $work.tar.gz"
