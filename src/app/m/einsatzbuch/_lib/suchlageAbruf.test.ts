import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migriereModule } from "@/core/test-datenbank";
import { istErlaubtesZiel, rufeSuchlage, type SuchlageAbrufOptionen } from "./suchlageAbruf";

const DIR = "./.data/einsatzbuch-suchlage-abruf-test";
const TOKEN = "d".repeat(64);

let server: Server;
let port: string;
let ca: string;
let anfragen: string[] = [];

beforeAll(async () => {
  // Ein Wegwerf-Zertifikat je Lauf, damit kein privater Schlüssel im Repo liegt.
  const ordner = mkdtempSync(join(tmpdir(), "suchlage-abruf-"));
  const [key, cert] = [join(ordner, "key.pem"), join(ordner, "cert.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", key, "-out", cert], { stdio: "ignore" });
  ca = readFileSync(cert, "utf8");
  server = createServer({ key: readFileSync(key), cert: ca }, (req, res) => {
    anfragen.push(`${req.method} ${req.url} ${req.headers.authorization}`);
    if (req.url === "/weiter") return void res.writeHead(302, { location: "/ziel" }).end();
    if (req.url === "/gross") return void res.writeHead(200).end(Buffer.alloc(4096));
    if (req.url === "/stumm") return;
    if (req.url?.endsWith("/verknuepfung")) return void res.writeHead(204).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      api_version: 1,
      missions: [{ id: 18, name: "Brandwache", location: null, state: "running", started_at_ms: null, closed_at_ms: null }],
    }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = String((server.address() as AddressInfo).port);
  rmSync(ordner, { recursive: true, force: true });
});
afterAll(() => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }));
beforeEach(() => { anfragen = []; });

/** Im Test ist die eigene Loopback-Adresse „öffentlich“, und der Zufallsport steht für 443. */
const offen = (): SuchlageAbrufOptionen => ({ erlaubt: (ip) => ip === "127.0.0.1" || ip === "::1", port, ca });
const HEADERS = { Authorization: `Bearer ${TOKEN}` };

/** Verbindung samt offener Verknüpfung: So laufen POST und GET in einem Abruf. */
async function verbunden(adresse: string) {
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("einsatzbuch");
  const { getDb } = await import("../_db/client");
  const { umsystemVerknuepfung } = await import("../_db/schema");
  const { verbindeSuchlage } = await import("./umsysteme");
  const db = getDb();
  verbindeSuchlage(db, `${adresse}/kiosk#${TOKEN}`, "Verwaltung", new Date());
  db.insert(umsystemVerknuepfung).values({ system: "suchlage", einsatzId: "17", rechnerId: "r1", block: 1, gemeldetAm: new Date() }).run();
  return { db, offen: () => db.select().from(umsystemVerknuepfung).get()?.weitergegebenAm === null };
}

describe("Abruf bei Suchlage (IDA-515)", () => {
  it("erlaubt nur https auf 443 ohne Anmeldedaten und keine IP im eigenen Netz", () => {
    for (const ja of ["https://suchlage.example.org/x", "https://suchlage.example.org:443/x", "https://93.184.216.34/x"]) {
      expect(istErlaubtesZiel(new URL(ja)), ja).toBe(true);
    }
    for (const nein of ["http://suchlage.example.org/x", "https://suchlage.example.org:8443/x", "https://a:b@suchlage.example.org/x",
      "https://127.0.0.1/x", "https://10.0.0.5/x", "https://169.254.169.254/x", "https://[::1]/x", "https://[::ffff:10.0.0.1]/x", "https://0x7f000001/x"]) {
      expect(istErlaubtesZiel(new URL(nein)), nein).toBe(false);
    }
  });

  it("ein erlaubtes Ziel bekommt POST und GET", async () => {
    const { suchlageEinsaetze } = await import("./umsysteme");
    const v = await verbunden(`https://localhost:${port}`);
    const liste = await suchlageEinsaetze(v.db, (url, anfrage) => rufeSuchlage(url, anfrage, offen()));
    expect(liste.ok && liste.einsaetze.map((e) => e.id)).toEqual(["18"]);
    expect(anfragen).toEqual([
      `POST /api/einsatztagebuch/v1/einsaetze/17/verknuepfung Bearer ${TOKEN}`,
      `GET /api/einsatztagebuch/v1/einsaetze Bearer ${TOKEN}`,
    ]);
    expect(v.offen()).toBe(false);
  });

  it("IP im eigenen Netz, interner Name und fremder Port erreichen weder POST noch GET", async () => {
    const { suchlageEinsaetze, gibVerknuepfungenWeiter } = await import("./umsysteme");
    const faelle: [string, SuchlageAbrufOptionen][] = [
      [`https://127.0.0.1:${port}`, { port, ca }],
      // Der Name fällt erst beim Verbinden auf, in `lookup`.
      [`https://localhost:${port}`, { port, ca }],
      [`https://localhost:${port}`, { ...offen(), port: undefined }],
    ];
    for (const [adresse, optionen] of faelle) {
      const v = await verbunden(adresse);
      const abruf = (url: string, anfrage: Parameters<typeof rufeSuchlage>[1]) => rufeSuchlage(url, anfrage, optionen);
      await gibVerknuepfungenWeiter(v.db, abruf);
      expect(await suchlageEinsaetze(v.db, abruf), adresse).toEqual({ ok: false, grund: "nicht_erreichbar" });
      expect(v.offen()).toBe(true);
    }
    expect(anfragen).toEqual([]);
    await expect(rufeSuchlage(`https://localhost:${port}/x`, { headers: HEADERS }, { port, ca })).rejects.toMatchObject({ code: "EGESPERRT" });
  });

  it("folgt keiner Weiterleitung und hält Größe und Frist ein", async () => {
    const basis = `https://localhost:${port}`;
    await expect(rufeSuchlage(`${basis}/weiter`, { headers: HEADERS }, offen())).rejects.toThrow("Weiterleitung");
    await expect(rufeSuchlage(`${basis}/gross`, { headers: HEADERS }, { ...offen(), maxBytes: 1024 })).rejects.toThrow("zu groß");
    await expect(rufeSuchlage(`${basis}/stumm`, { headers: HEADERS }, { ...offen(), zeitMs: 200 })).rejects.toThrow();
    expect(anfragen.map((a) => a.split(" ")[1])).toEqual(["/weiter", "/gross", "/stumm"]);
  });
});
