import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { newId } from "../../_db/schema";
import { HANDLAGER_ID } from "../konstanten";
import { erledigeMangel, legeMangelAn, mangel, oeffneMangelWieder } from "./daten";
import { loescheAbgelaufeneFotos } from "./fotoFrist";
import { legeFotoAb, leseFoto } from "./fotos";

const GRENZE = "2026-12-30";
let t: TestDb;
let ordner: string;
beforeEach(() => {
  t = migrierteTestDb();
  ordner = mkdtempSync(join(tmpdir(), "maengel-frist-"));
  vi.stubEnv("DATA_DIR", ordner);
});
afterEach(() => {
  t.schliessen();
  vi.unstubAllEnvs();
  rmSync(ordner, { recursive: true, force: true });
});

async function melde(erledigt: string | null): Promise<string> {
  const id = newId();
  for (const n of [0, 1]) await legeFotoAb(id, n, Buffer.from("jpeg"));
  legeMangelAn(t.db, {
    id, lagerortId: HANDLAGER_ID, punkte: ["Verschmutzt"], beschreibung: "Fleck", melderName: null,
    quelle: { quelleTyp: "token", quelleId: "123-456" }, fotos: 2, jetzt: new Date("2025-01-01T12:00:00Z"),
  });
  if (erledigt) erledigeMangel(t.db, id, "sub-1", "gereinigt", new Date(erledigt));
  return id;
}

describe("Fotos erledigter Mängel nach Ablauf", () => {
  it("löscht nur, was am Grenztag oder davor erledigt wurde, und lässt die Meldung stehen", async () => {
    const alt = await melde("2026-12-30T12:00:00Z");
    // 23:30 UTC am Grenztag ist in Berlin schon der Tag danach.
    const knapp = await melde("2026-12-30T23:30:00Z");
    const offen = await melde(null);
    expect(loescheAbgelaufeneFotos(t.db, GRENZE)).toBe(1);

    expect(mangel(t.db, alt)).toMatchObject({ fotos: 0, beschreibung: "Fleck", erledigtVermerk: "gereinigt" });
    expect(await leseFoto(alt, 0)).toBeNull();
    expect(await leseFoto(alt, 1)).toBeNull();
    for (const id of [knapp, offen]) {
      expect(mangel(t.db, id)?.fotos).toBe(2);
      expect(await leseFoto(id, 1)).not.toBeNull();
    }
    expect(loescheAbgelaufeneFotos(t.db, GRENZE)).toBe(0);
  });

  it("behält die Fotos eines wieder geöffneten Mangels", async () => {
    const id = await melde("2026-01-01T12:00:00Z");
    oeffneMangelWieder(t.db, id);
    expect(loescheAbgelaufeneFotos(t.db, GRENZE)).toBe(0);
    expect(await leseFoto(id, 0)).not.toBeNull();
  });
});
