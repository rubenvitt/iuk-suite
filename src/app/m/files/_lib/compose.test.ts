import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Der Weg zu clamd ist eine STACK-Aenderung, und kein anderes Gate beruehrt
 * ihn: E2E benutzt kein Compose (dort laeuft `scripts/fake-clamd.mjs`),
 * `pnpm build` liest keine `compose.yaml`, und `docker compose config` prueft
 * nur die Syntax. Ein Netz zu viel, ein Mount zu wenig oder ein fehlendes `:-`
 * faellt damit erst in Produktion auf — als „kaputtes Modul" (Plan T24).
 *
 * WARUM DIESER SCAN DEN YAML-BAUM SELBST ZERLEGT und nicht nur `includes()`
 * ueber die ganze Datei sucht: die tragenden Aussagen sind BLOCK-BEZOGEN.
 * „`suite_data` ist im Sidecar NICHT gemountet" ist per Volltextsuche
 * unbeweisbar, weil `suite_data:/data` unter `suite` voellig zu Recht steht. Ein `yaml`-Paket steht
 * als DIREKTE Abhaengigkeit nicht zur Verfuegung (`js-yaml` liegt nur
 * transitiv im Store), also zerlegt dieser Test die zwei Ebenen, die die Datei
 * hat, ueber die Einrueckung — fuer eine Datei mit zwei Services ist das
 * ehrlich, und die Alternative waere eine undeklarierte Abhaengigkeit.
 */

const WURZEL = path.resolve(__dirname, "../../../../..");

const composeZeilen = readFileSync(path.join(WURZEL, "compose.yaml"), "utf8").split("\n");
const envBeispiel = readFileSync(path.join(WURZEL, ".env.example"), "utf8");

/** Einrueckungstiefe; -1 fuer Leerzeilen, damit sie einen Block nicht beenden. */
function tiefe(zeile: string): number {
  if (zeile.trim() === "") return -1;
  return zeile.length - zeile.trimStart().length;
}

/** Zeile eines Schluessels auf genau dieser Tiefe — samt etwaigem Inline-Wert. */
function kopfzeile(zeilen: string[], name: string, ebene: number): string | undefined {
  const praefix = " ".repeat(ebene) + name + ":";
  return zeilen.find((z) => z === praefix || z.startsWith(praefix + " "));
}

/**
 * Rumpf eines Schluessels: alle folgenden Zeilen, die TIEFER eingerueckt sind.
 * Die Tiefe ist der Anker, nicht die Reihenfolge — nur so treffen `volumes:`
 * auf Ebene 0 und `volumes:` auf Ebene 4 nicht dieselbe Suche.
 */
function rumpf(zeilen: string[], name: string, ebene: number): string[] {
  const kopf = kopfzeile(zeilen, name, ebene);
  if (kopf === undefined) return [];
  const raus: string[] = [];
  for (let i = zeilen.indexOf(kopf) + 1; i < zeilen.length; i++) {
    const t = tiefe(zeilen[i]);
    if (t === -1) continue;
    if (t <= ebene) break;
    raus.push(zeilen[i]);
  }
  return raus;
}

/**
 * Eintraege einer Liste, in BEIDEN YAML-Schreibweisen: `networks: [proxy, clamav]`
 * (Flow, so steht es im Spec-Schnipsel §6.5) und `- proxy` untereinander
 * (Block, so steht `volumes:` heute in der Datei). Wer nur eine Form kennt,
 * hat einen Test, der bei einer harmlosen Umformatierung rot wird — und der
 * dann als „falscher Alarm" entfernt wird.
 */
function liste(zeilen: string[], name: string, ebene: number): string[] {
  const kopf = kopfzeile(zeilen, name, ebene);
  if (kopf === undefined) return [];
  const inline = kopf.slice((" ".repeat(ebene) + name + ":").length).trim();
  if (inline.startsWith("[")) {
    return inline
      .replace(/^\[/, "")
      .replace(/\].*$/, "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "");
  }
  const koerper = rumpf(zeilen, name, ebene);
  const direkt = koerper.filter((z) => z.trim().startsWith("- "));
  if (direkt.length === 0) return [];
  // Nur die DIREKTEN Kinder: `env_file` traegt `- path: .env` eine Ebene
  // tiefer, und das ist kein Eintrag dieser Liste.
  const flach = Math.min(...direkt.map(tiefe));
  return direkt
    .filter((z) => tiefe(z) === flach)
    .map((z) => z.trim().slice(2).replace(/#.*$/, "").trim());
}

const services = rumpf(composeZeilen, "services", 0);
const suite = rumpf(services, "suite", 2);
const netze = rumpf(composeZeilen, "networks", 0);
const benannteVolumes = rumpf(composeZeilen, "volumes", 0);

/*
 * Seit INFRA-25 hat dieser Stack keinen eigenen clamav-Sidecar mehr: clamd ist der gemeinsame
 * Stack `clamav` des Servers (Repo iuk-server, `stacks/clamav`, dort auch die clamd.conf mit
 * `FILES_AV_MAX_BYTES` und `AlertExceedsMax`). Er legt das interne Netz `clamav` an und mountet
 * `files_data`, `aufgaben_data` und `kommplan_scan` als `external` lesend unter denselben Pfaden.
 * Was davon in DIESER Datei stehen muss, halten die Punkte hier fest; die Gegenseite kann kein
 * Test dieses Repos sehen.
 */
describe("compose.yaml — clamd ist der gemeinsame Stack des Servers (INFRA-25)", () => {
  it("Punkt 1: kein eigener Sidecar mehr — kein Dienst `clamav`, kein `clamav_db`, kein Netz `av`", () => {
    // Ein zweiter clamd im Projekt hiesse auf dem Netz `clamav` ein zweiter Träger des Namens
    // `clamav` — welcher antwortet, entschiede Dockers DNS, nicht diese Datei.
    expect(kopfzeile(services, "clamav", 2)).toBeUndefined();
    expect(kopfzeile(benannteVolumes, "clamav_db", 2)).toBeUndefined();
    expect(kopfzeile(netze, "av", 2)).toBeUndefined();
  });

  it("Punkt 2: das Netz `clamav` ist `external` — angelegt (und `internal`) vom gemeinsamen Stack", () => {
    expect(kopfzeile(netze, "clamav", 2), "Netz `clamav` ist deklariert").toBeTruthy();
    expect(rumpf(netze, "clamav", 2).join("\n")).toMatch(/external:\s*true/);
  });

  it("Punkt 5: suite hat KEIN `depends_on` auf clamav — Compose kennt keine Abhängigkeit über Projekte", () => {
    // Stuende es noch da, bräche `docker compose config` ab („depends on undefined service").
    expect(rumpf(suite, "depends_on", 4).join("\n")).not.toMatch(/clamav/);
  });

  it("Punkt 6b: die gemeinsame gid ist eine Variable MIT Vorbelegung (`:-`)", () => {
    /*
     * `storage.ts` schreibt Blobs 0o640 und Ablagen 0o750 und beruft sich auf „gemeinsame
     * gid" als die geltende der zwei zugelassenen Varianten — hergestellt wird sie aber
     * erst hier. Fehlt die Zeile, betritt clamd die 0750-Verzeichnisse nicht („File path
     * check failure: Permission denied"), und nach FILES_AV_VERSUCHE steht
     * `av_status = 'error'`: fail-closed, Download dauerhaft gesperrt, Anblick eines
     * kaputten Moduls. Kein anderes Gate beruehrt das — E2E benutzt kein Compose, und in
     * einem Container laeuft der Testlauf ohnehin nicht. Den Wert (clamds gid) traegt die
     * `.env` des Servers: auf iuk-server `SUITE_USER=1001:101`.
     *
     * `:-` woertlich samt Doppelpunkt: eine nicht gesetzte Variable macht Compose zum
     * LEEREN String, und ein leerer `user:`-Wert laesst `docker compose config` scheitern.
     *
     * Und die Vorbelegung ist NICHT frei waehlbar: die uid MUSS 1001 sein (nextjs, der
     * Eigentuemer von /data und /data/files im Image), sonst nimmt das blosse Einfuehren
     * dieser Zeile jedem Host, der die Variable nicht setzt, den Zugriff auf seine eigenen
     * Daten. Die gid 1001 (nodejs) ist dagegen bewusst NICHT die des Images: `USER nextjs`
     * laeuft als 1001:65533(nogroup), weil das Dockerfile kein `-G nodejs` setzt. 1001 ist
     * die Gruppe, der /data ohnehin gehoert — die Zeile korrigiert das mit, statt `nogroup`
     * einzufrieren.
     */
    expect(suite.join("\n")).toContain("${SUITE_USER:-1001:1001}");
  });

  it("Punkt 8: suite haengt an `proxy` UND `clamav` — sonst erreicht sie clamd nicht", () => {
    // Fehlt `clamav`, laeuft jeder Scan in ECONNREFUSED (bzw. der Name loest nicht auf)
    // und nach FILES_AV_VERSUCHE in `av_status = 'error'`. Fail-closed, in Produktion,
    // und es sieht wie ein kaputtes Modul aus.
    const netzeSuite = liste(suite, "networks", 4);
    expect(netzeSuite).toContain("proxy");
    expect(netzeSuite).toContain("clamav");
  });

  it("Punkt 9: die drei Scan-Volumes tragen ihren festen Namen und liegen unter den Pfaden, die clamd erwartet", () => {
    // clamd bekommt per `zSCAN` einen PFAD aus diesem Container. Der gemeinsame Stack mountet
    // die Volumes per NAMEN (`external`) unter denselben Pfaden; ein Projektpraefix vor dem
    // Namen oder ein anderer Pfad zeigte clamd ein LEERES Verzeichnis, und er antwortete auf
    // jeden `zSCAN` mit „Can't access file ERROR".
    const mounts = liste(suite, "volumes", 4);
    for (const [name, ziel] of [
      ["files_data", "/data/files"],
      ["aufgaben_data", "/data/aufgaben"],
      ["kommplan_scan", "/data/kommplan-scan"],
    ]) {
      expect(mounts, `${name} unter ${ziel}`).toContain(`${name}:${ziel}`);
      expect(rumpf(benannteVolumes, name, 2).join("\n"), `${name} hat \`name: ${name}\``).toMatch(
        new RegExp(`^\\s{4}name:\\s*${name}\\s*$`, "m"),
      );
    }
    // Die Datenbanken (portal.db, qr.db, feedback.db, files.db …) liegen in `suite_data`.
    // clamd darf sie nicht sehen — deshalb liegen die Blobs in eigenen Volumes.
    expect(mounts).toContain("suite_data:/data");
  });

  it("Punkt 9b: kommplan_scan — das Backup mountet es nicht, und der Mountpunkt gehoert der Suite (Logo-Scan, kommplan Phase 4)", () => {
    // Nur Wegwerfdateien: das Logo selbst liegt in kommplan.db, die das Backup über suite_data sichert.
    expect(liste(rumpf(services, "backup", 2), "volumes", 4).filter((m) => m.startsWith("kommplan_scan:"))).toEqual([]);
    // Ohne diese Zeile gehört der Mountpunkt root, und jeder Logo-Upload scheitert (Dockerfile, Kommentar über /data/files).
    expect(readFileSync(path.join(WURZEL, "Dockerfile"), "utf8")).toMatch(/^RUN mkdir -p [^\n]*\/data\/kommplan-scan[^\n]*&& chown nextjs:nodejs [^\n]*\/data\/kommplan-scan/m);
    expect(readFileSync(path.join(WURZEL, "src/app/m/kommplan/_lib/logoScan.ts"), "utf8")).toContain('resolve(env.DATA_DIR ?? "./.data", "kommplan-scan")');
  });
});

describe(".env.example — der Betreiberknopf fuer clamd", () => {
  it("nennt `SUITE_USER` mit der gid des gemeinsamen clamd, und die Sidecar-Knoepfe sind weg", () => {
    // `SUITE_USER` ist in `compose.yaml` vorbelegt, also OPTIONAL — und genau deshalb faende
    // ihn ohne diese Zeilen niemand, der ihn braucht.
    expect(envBeispiel).toContain("SUITE_USER=1001:101");
    expect(envBeispiel).not.toMatch(/^#?\s*SUITE_CLAMAV_(IMAGE|START_PERIOD)=/m);
  });
});
