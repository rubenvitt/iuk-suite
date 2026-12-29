import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pruefeFoto, pruefeUpload, scanneUpload, uploadAvKonfig, uploadScanWurzel } from "./upload";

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
    expect(await pruefeFoto(Buffer.from("x"), "fahrzeuge")).toMatchObject({ fehler: expect.stringContaining("Das Foto enthält Schadsoftware") });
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
    expect(await pruefeFoto(Buffer.from("x"), "lagerbuch")).toMatchObject({ status: 503, fehler: expect.stringContaining("ohne Foto senden") });
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[lagerbuch\]\[upload-scan\] Prüfung nicht möglich: ECONNREFUSED/));
  });

  it("null Bytes brauchen keinen Scanner", async () => {
    expect(await scanneUpload(new Uint8Array(0), "radio")).toEqual({ art: "clean" });
  });

  it("Vorgaben: clamav, 3310, 30 s", () => {
    expect(uploadAvKonfig({})).toEqual({ host: "clamav", port: 3310, timeoutMs: 90_000 });
  });
});
