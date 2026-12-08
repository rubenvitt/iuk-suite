import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openModuleDatabase } from "@/core/db";
import * as schema from "../../../_db/schema";
import type { AbstimmenDb } from "../../../_db/client";
import { wahlUrne } from "../../../_db/schema";
import { mitSicheremLoeschen, verbindung } from "./sicherLoeschen";

const MARKE = "CHIFFRE-MARKE-".concat("q7Zk3vN8".repeat(20));

let ordner: string;
let db: AbstimmenDb;

/** Alles, was von der Datenbank auf der Platte liegt: Hauptdatei und WAL. */
function plattenInhalt(): string {
  const dateien = ["u.db", "u.db-wal"].map((n) => join(ordner, n)).filter((p) => existsSync(p));
  return dateien.map((p) => readFileSync(p).toString("latin1")).join("\n");
}

beforeEach(() => {
  ordner = mkdtempSync(join(tmpdir(), "abstimmen-urne-"));
  db = drizzle(openModuleDatabase(join(ordner, "u.db")), { schema }) as unknown as AbstimmenDb;
  migrate(db, { migrationsFolder: "src/app/m/abstimmen/_db/migrations" });
  verbindung(db).pragma("foreign_keys = OFF");
  db.insert(wahlUrne).values({ id: "u1", wahlId: "w1", chiffre: MARKE }).run();
  verbindung(db).pragma("wal_checkpoint(TRUNCATE)");
});
afterEach(() => {
  verbindung(db).close();
  rmSync(ordner, { recursive: true, force: true });
});

describe("mitSicheremLoeschen — die Urne verschwindet auch von der Platte", () => {
  it("ohne Schutz bleibt die Chiffre nach dem Löschen und Checkpoint in der Datei stehen (Gegenprobe)", () => {
    expect(plattenInhalt()).toContain(MARKE);
    db.delete(wahlUrne).where(eq(wahlUrne.wahlId, "w1")).run();
    verbindung(db).pragma("wal_checkpoint(TRUNCATE)");
    expect(plattenInhalt()).toContain(MARKE);
  });

  it("mit Schutz ist sie weder in der Hauptdatei noch im WAL", () => {
    mitSicheremLoeschen(db, () => db.delete(wahlUrne).where(eq(wahlUrne.wahlId, "w1")).run());
    expect(db.select().from(wahlUrne).all()).toEqual([]);
    expect(plattenInhalt()).not.toContain(MARKE);
  });

  it("stellt `secure_delete` danach wieder zurück und reicht das Ergebnis durch", () => {
    const vorher = verbindung(db).pragma("secure_delete", { simple: true });
    expect(mitSicheremLoeschen(db, () => 42)).toBe(42);
    expect(verbindung(db).pragma("secure_delete", { simple: true })).toBe(vorher);
  });

  it("stellt `secure_delete` auch zurück, wenn die Arbeit wirft", () => {
    const vorher = verbindung(db).pragma("secure_delete", { simple: true });
    expect(() => mitSicheremLoeschen(db, () => { throw new Error("kaputt"); })).toThrow("kaputt");
    expect(verbindung(db).pragma("secure_delete", { simple: true })).toBe(vorher);
  });
});
