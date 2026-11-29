import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artikel, buchungen, chargen, lagerorte, tokens } from "@/app/m/lagerbuch/_db/schema";
import { migrierteTestDb, type TestDb } from "@/app/m/lagerbuch/_db/testdb";
import { setzeDemoAuf } from "./demo-lagerbuch";

let quelle: TestDb;
let ziel: string;
const FRUEHER = new Date("2026-11-01T10:00:00Z");
const sha = (datei: string) => createHash("sha256").update(readFileSync(datei)).digest("hex");
const aufruf = () => ({ quelle: quelle.sqlite.name, ziel, fahrzeug: "RTW1", namen: ["RTW A", "RTW B"], basis: "https://uebung.example" });

beforeEach(() => {
  quelle = migrierteTestDb("lagerbuch-demo-quelle-");
  ziel = mkdtempSync(join(tmpdir(), "lagerbuch-demo-ziel-"));
  const { db } = quelle;
  db.insert(lagerorte).values({ id: "rtw", name: "RTW 1", typ: "fahrzeug", kennung: "RTW1" }).run();
  db.insert(artikel).values({ id: "a1", name: "Kompresse", einheit: "Stk.", fach: "F", createdAt: FRUEHER }).run();
  db.insert(chargen).values({ id: "c1", artikelId: "a1", chargenNr: "L1", verfall: "2028-01", createdAt: FRUEHER }).run();
  db.insert(buchungen).values({
    id: "b1", ts: FRUEHER, typ: "zugang", artikelId: "a1", chargeId: "c1", lagerortId: "rtw", menge: 5,
    quelleTyp: "oidc", quelleId: "u1",
  }).run();
  db.insert(tokens).values({ id: "t-alt", code: "111-111", label: "Kärtchen", createdAt: FRUEHER, createdBy: "u1" }).run();
});
afterEach(() => {
  quelle.schliessen();
  rmSync(ziel, { recursive: true, force: true });
});

describe("setzeDemoAuf", () => {
  it("lässt die Quelldatei bytegleich", async () => {
    const vorher = sha(quelle.sqlite.name);
    await setzeDemoAuf(aufruf());
    expect(sha(quelle.sqlite.name)).toBe(vorher);
    expect(quelle.db.select().from(tokens).all()).toMatchObject([{ id: "t-alt", aktiv: true }]);
  });

  it("schreibt lagerbuch.db und dienstabend-codes.html in den Zielordner", async () => {
    const e = await setzeDemoAuf(aufruf());
    expect(e.teams).toHaveLength(2);
    const fertig = new Database(join(ziel, "lagerbuch.db"), { readonly: true });
    // Die Kopie trägt auch, was in der Quelle erst im WAL stand.
    expect(fertig.prepare("select count(*) as n from lagerorte where name in ('RTW A', 'RTW B')").get()).toEqual({ n: 2 });
    expect(fertig.prepare("select aktiv from tokens where id = 't-alt'").get()).toEqual({ aktiv: 0 });
    fertig.close();
    const html = readFileSync(join(ziel, "dienstabend-codes.html"), "utf8");
    expect(html).toContain(`https://uebung.example/t/${e.teams[0].code}`);
  });

  it("legt eine vorhandene Zieldatei mit Zeitstempel beiseite", async () => {
    await setzeDemoAuf(aufruf());
    const erste = sha(join(ziel, "lagerbuch.db"));
    await setzeDemoAuf(aufruf());
    const beiseite = readdirSync(ziel).filter((d) => /^lagerbuch\.\d{8}-\d{6}\.db$/.test(d));
    expect(beiseite).toHaveLength(1);
    expect(sha(join(ziel, beiseite[0]))).toBe(erste);
    expect(sha(join(ziel, "lagerbuch.db"))).not.toBe(erste);
  });

  it("bricht ab, wenn die Quelle im Zielordner liegt", async () => {
    await setzeDemoAuf(aufruf());
    const imZiel = { ...aufruf(), quelle: join(ziel, "lagerbuch.db") };
    const vorher = readdirSync(ziel).sort();
    await expect(setzeDemoAuf(imZiel)).rejects.toThrow(/Zielordner/);
    expect(readdirSync(ziel).sort()).toEqual(vorher);
  });

  it("hinterlässt nichts Halbfertiges und lässt eine vorhandene Zieldatei stehen, wenn das Fahrzeug fehlt", async () => {
    await expect(setzeDemoAuf({ ...aufruf(), fahrzeug: "KTW 9" })).rejects.toThrow(/nicht gefunden/);
    expect(readdirSync(ziel)).toEqual([]);
    await setzeDemoAuf(aufruf());
    const vorher = sha(join(ziel, "lagerbuch.db"));
    await expect(setzeDemoAuf({ ...aufruf(), fahrzeug: "KTW 9" })).rejects.toThrow(/nicht gefunden/);
    expect(sha(join(ziel, "lagerbuch.db"))).toBe(vorher);
    expect(readdirSync(ziel).sort()).toEqual(["dienstabend-codes.html", "lagerbuch.db"]);
  });
});
