import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase } from "@/core/db";
import journal from "./migrations/meta/_journal.json";
import * as schema from "./schema";

const ORDNER = "src/app/m/wiki/_db/migrations";
let weg: string[] = [];
afterEach(() => { for (const o of weg) rmSync(o, { recursive: true, force: true }); weg = []; });

/** Ein Migrationsordner mit nur den ersten `n` Migrationen — der Stand vor einer neuen. */
function bisMigration(n: number): string {
  const o = mkdtempSync(join(tmpdir(), "wiki-mig-"));
  weg.push(o);
  cpSync(ORDNER, o, { recursive: true });
  writeFileSync(join(o, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, n) }));
  return o;
}

describe("0001_gruppen (WIKI-3)", () => {
  it("macht aus Pocket-ID-Gruppennamen Wiki-Gruppen ohne Mitglieder; kein Bereich steht danach offener", () => {
    const db = drizzle(openModuleDatabase(":memory:"), { schema });
    migrate(db, { migrationsFolder: bisMigration(1) });
    db.$client.exec(`INSERT INTO bereiche (id, name, slug, lesen, schreiben, angelegt_am, geaendert_am) VALUES
      ('b1', 'Drohnen', 'drohnen', '["uav","zugfuehrung"]', '["uav"]', 1, 1),
      ('b2', 'Funk', 'funk', '[]', '["iuk"]', 1, 1),
      ('b3', 'Offen', 'offen', '[]', '[]', 1, 1)`);
    migrate(db, { migrationsFolder: ORDNER });

    const gruppen = db.select().from(schema.gruppen).all();
    expect(gruppen.map((g) => g.name).sort()).toEqual(["iuk", "uav", "zugfuehrung"]);
    for (const g of gruppen) expect(g.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const id = (name: string) => gruppen.find((g) => g.name === name)!.id;
    const b = Object.fromEntries(db.select().from(schema.bereiche).all().map((x) => [x.id, x]));
    expect([...b.b1!.lesen].sort()).toEqual([id("uav"), id("zugfuehrung")].sort());
    expect(b.b1!.schreiben).toEqual([id("uav")]);
    expect(b.b1!.lesenAlle).toBe(false);
    expect(b.b2).toMatchObject({ lesenAlle: true, lesen: [], schreiben: [id("iuk")] });
    expect(b.b3).toMatchObject({ lesenAlle: true, lesen: [], schreiben: [] });
    expect(db.select().from(schema.gruppenMitglieder).all()).toEqual([]);
  });
});
