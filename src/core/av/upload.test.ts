import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gibScanPlatzFrei, nimmScanPlatz, SCAN_PARALLEL, SCAN_WARTEND_MAX } from "./scanPlatz";
import { pruefeFoto, pruefeUpload, scanneUpload, uploadAvKonfig, uploadScanWurzel } from "./upload";

/** Reicht für den Vorfilter: beginnt wie ein JPEG. */
const BILD = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

/** Ein clamd-Sprecher auf einem freien Port (Vorbild `gemeinschaft/_lib/vertragScan.test.ts`). */
async function lausche(reagiere: (pfad: string) => string) {
  const server = net.createServer((v) => {
    let puffer = "";
    v.on("data", (s) => {
      puffer += s.toString("utf8");
      const ende = puffer.indexOf("\0");
      if (ende >= 0) v.end(`${reagiere(puffer.slice(0, ende).replace(/^zSCAN /, ""))}\0`);
    });
    v.on("error", () => {});
  });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  const port = (server.address() as net.AddressInfo).port;
  vi.stubEnv("UPLOAD_AV_HOST", "127.0.0.1");
  vi.stubEnv("UPLOAD_AV_PORT", String(port));
  vi.stubEnv("UPLOAD_AV_TIMEOUT_MS", "2000");
  offen.push(server);
  return server;
}

let dir: string;
const offen: net.Server[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "upload-scan-"));
  vi.stubEnv("DATA_DIR", dir);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  await Promise.all(offen.splice(0).map((s) => new Promise((fertig) => s.close(fertig))));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("Virenscan der Uploads (IDA-494)", () => {
  it("clamd liest genau die angekommenen Bytes im Scan-Volume (0640), danach ist die Datei weg", async () => {
    const gesehen: { inhalt: string; modus: number; pfad: string }[] = [];
    await lausche((pfad) => { gesehen.push({ inhalt: readFileSync(pfad, "utf8"), modus: statSync(pfad).mode & 0o777, pfad }); return `${pfad}: OK`; });
    const quelle = join(dir, "gross.pdf");
    writeFileSync(quelle, "von der Platte", { mode: 0o600 });
    expect(await pruefeUpload(Buffer.from("aus dem Speicher"), "wiki")).toBeNull();
    expect(await pruefeUpload({ pfad: quelle }, "wartung")).toBeNull();
    expect(gesehen.map((g) => [g.inhalt, g.modus])).toEqual([["aus dem Speicher", 0o640], ["von der Platte", 0o640]]);
    expect(gesehen[0].pfad.startsWith(join(dir, "kommplan-scan", "wiki"))).toBe(true);
    expect(readdirSync(uploadScanWurzel("wiki"))).toEqual([]);
    expect(readdirSync(uploadScanWurzel("wartung"))).toEqual([]);
    expect(readFileSync(quelle, "utf8")).toBe("von der Platte"); // die Quelle gehört dem Aufrufer
  });

  it("ein Fund lehnt mit 422 ab und steht im Log", async () => {
    await lausche((pfad) => `${pfad}: Win.Test.EICAR_HDB-1 FOUND`);
    expect(await pruefeUpload(Buffer.from("x"), "wiki")).toMatchObject({ grund: "fund", status: 422, fehler: expect.stringContaining("Die Datei enthält Schadsoftware") });
    expect(await pruefeFoto(BILD, "fahrzeuge")).toMatchObject({ fehler: expect.stringContaining("Das Foto enthält Schadsoftware") });
    expect(console.error).toHaveBeenCalledWith("[wiki][upload-scan] Fund: Win.Test.EICAR_HDB-1");
    expect(readdirSync(uploadScanWurzel("wiki"))).toEqual([]);
  });

  it("eine überschrittene Scan-Grenze gibt nicht frei, heißt aber nicht Schadsoftware", async () => {
    await lausche((pfad) => `${pfad}: Heuristics.Limits.Exceeded.MaxScanTime FOUND`);
    expect(await pruefeUpload(Buffer.from("x"), "wartung")).toMatchObject({ grund: "fund", fehler: expect.stringContaining("nicht vollständig") });
  });

  it("fail-closed: ohne Scanner, bei unklarer Antwort und bei fehlender Quelle 503", async () => {
    const s = await lausche(() => "Can't access file ERROR");
    expect(await pruefeUpload(Buffer.from("x"), "wiki")).toMatchObject({ grund: "scanner", status: 503 });
    expect(await pruefeUpload({ pfad: join(dir, "fehlt") }, "wartung")).toMatchObject({ grund: "scanner" });
    await new Promise((fertig) => s.close(fertig));
    offen.length = 0;
    expect(await pruefeFoto(BILD, "lagerbuch")).toMatchObject({ status: 503, fehler: expect.stringContaining("ohne Foto senden") });
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[lagerbuch\]\[upload-scan\] Prüfung nicht möglich: ECONNREFUSED/));
  });

  it("null Bytes brauchen keinen Scanner", async () => {
    expect(await scanneUpload(new Uint8Array(0), "radio")).toEqual({ art: "clean" });
  });

  it("IDA-508: ein Foto ohne Bildkopf kommt gar nicht erst zum Scanner", async () => {
    const gesehen: string[] = [];
    await lausche((pfad) => { gesehen.push(pfad); return `${pfad}: OK`; });
    for (const b of [Buffer.from("<svg/>"), Buffer.from("%PDF-1.7"), new Uint8Array(0)]) {
      expect(await pruefeFoto(b, "lagerbuch")).toMatchObject({ grund: "format", status: 400 });
    }
    expect(gesehen).toEqual([]);
    const { default: sharp } = await import("sharp");
    const bild = sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } });
    for (const f of ["jpeg", "png", "webp", "gif", "tiff", "avif"] as const) {
      expect(await pruefeFoto(await bild.clone().toFormat(f).toBuffer(), "lagerbuch"), f).toBeNull();
    }
    expect(gesehen).toHaveLength(6);
  });

  it("IDA-508: höchstens SCAN_PARALLEL Prüfungen zugleich, die übrigen warten, bei voller Schlange sofort 503", async () => {
    let gleichzeitig = 0;
    let hoechstens = 0;
    const antworten: (() => void)[] = [];
    const server = net.createServer((v) => {
      hoechstens = Math.max(hoechstens, ++gleichzeitig);
      v.on("data", (d) => antworten.push(() => { gleichzeitig--; v.end(`${d.toString("utf8").replace(/^zSCAN /, "").replace("\0", "")}: OK\0`); }));
      v.on("error", () => {});
    });
    await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
    offen.push(server);
    vi.stubEnv("UPLOAD_AV_HOST", "127.0.0.1");
    vi.stubEnv("UPLOAD_AV_PORT", String((server.address() as net.AddressInfo).port));
    vi.stubEnv("UPLOAD_AV_TIMEOUT_MS", "20000");

    const angenommen = Array.from({ length: SCAN_PARALLEL + SCAN_WARTEND_MAX }, (_, i) => pruefeUpload(Buffer.from("x"), i % 2 ? "wiki" : "wartung"));
    await vi.waitFor(() => expect(antworten).toHaveLength(SCAN_PARALLEL));
    // Wer wartet, hat noch keine Wegwerfdatei geschrieben.
    expect(readdirSync(uploadScanWurzel("wiki")).length + readdirSync(uploadScanWurzel("wartung")).length).toBe(SCAN_PARALLEL);
    expect(await pruefeUpload(Buffer.from("x"), "wiki")).toMatchObject({ grund: "scanner", status: 503 });

    let fertig = false;
    const alle = Promise.all(angenommen).finally(() => { fertig = true; });
    while (!fertig) { antworten.splice(0).forEach((a) => a()); await new Promise((r) => setTimeout(r, 5)); }
    expect(await alle).toEqual(angenommen.map(() => null));
    expect(hoechstens).toBe(SCAN_PARALLEL);
    expect(await Promise.all([0, 0, 0, 0].map(() => nimmScanPlatz(1)))).toEqual([true, true, true, true]); // alle Plätze wieder frei
    expect(await nimmScanPlatz(1)).toBe(false); // Wartezeit abgelaufen
    for (let i = 0; i < SCAN_PARALLEL; i++) gibScanPlatzFrei();
  });

  it("Vorgaben: clamav, 3310, 30 s", () => {
    expect(uploadAvKonfig({})).toEqual({ host: "clamav", port: 3310, timeoutMs: 90_000 });
  });
});
