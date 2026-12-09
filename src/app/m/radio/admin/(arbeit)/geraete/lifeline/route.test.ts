// IDA-417 — Riegel und Inhalt des Lifeline-Exports. Mocks und Sitzungen wie `../export/route.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openModuleDatabase } from "@/core/db";
import * as schema from "../../../../_db/schema";
import { devices } from "../../../../_db/schema";
import { blattZellen, mappenBytes } from "@/core/export/test-mappe";

vi.mock("next/navigation", () => ({
  redirect: (ziel: string) => { throw new Error(`NEXT_REDIRECT:${ziel}`); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

let sitzung: unknown = null;
vi.mock("@/core/auth", () => ({ auth: async () => sitzung }));

let testDb: ReturnType<typeof drizzle<typeof schema>> | null = null;
vi.mock("../../../../_db/client", () => ({ getDb: () => testDb }));

vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({
  bereitgestellteFahrzeuge: () => ({
    stand: null,
    fahrzeuge: [
      { id: "fz-1", art: "fahrzeug", typ: "RTW", funkrufname: "Rotkreuz Uelzen 11-83-1", funkkenner: "11-83-1",
        kennzeichen: "UE-RK 101", standort: "Wache Nord", aktiv: true },
      { id: "fz-2", art: "fahrzeug", typ: "KTW", funkrufname: "Rotkreuz Uelzen 11-85-1", funkkenner: null,
        kennzeichen: null, standort: "Wache Süd", aktiv: false },
    ],
  }),
}));

import { GET } from "./route";

const UPDATER_GRUPPE = "eine-updater-gruppe";
const ADMIN_SITZUNG = { user: { id: "sub-admin", name: "Adam Admin", groups: ["radio-admin"] } };
const UPDATER_SITZUNG = { user: { id: "sub-updater", name: "Uwe Updater", groups: [UPDATER_GRUPPE] } };

let tmp: string;
let sqlite: Database.Database;
const alt = {
  SUITE_ADMIN_GROUP_RADIO: process.env.SUITE_ADMIN_GROUP_RADIO,
  SUITE_UPDATER_GROUP_RADIO: process.env.SUITE_UPDATER_GROUP_RADIO,
  SUITE_HOST_RADIO: process.env.SUITE_HOST_RADIO,
};

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "radio-lifeline-"));
  sqlite = openModuleDatabase(join(tmp, "radio.db"));
  migrate(drizzle(sqlite), { migrationsFolder: "src/app/m/radio/_db/migrations" });
  testDb = drizzle(sqlite, { schema });
  const jetzt = new Date(1_700_000_000_000);
  testDb.insert(devices).values([
    { id: "g-1", issi: "1234501", opta: "4-83-1", deviceType: "Fahrzeugfunk", fahrzeugId: "fz-1", createdAt: jetzt, updatedAt: jetzt },
    { id: "g-2", issi: "1234502", opta: "HRT", deviceType: "Handfunk", fahrzeugId: "fz-1", createdAt: jetzt, updatedAt: jetzt },
  ]).run();
  sitzung = ADMIN_SITZUNG;
  delete process.env.SUITE_ADMIN_GROUP_RADIO;
  delete process.env.SUITE_HOST_RADIO;
  process.env.SUITE_UPDATER_GROUP_RADIO = UPDATER_GRUPPE;
});

afterEach(() => {
  testDb = null;
  sqlite.close();
  rmSync(tmp, { recursive: true, force: true });
  for (const [name, wert] of Object.entries(alt)) {
    if (wert === undefined) delete process.env[name];
    else process.env[name] = wert;
  }
});

function anfrage(host = "radio.localtest.me"): Request {
  return new Request("http://radio.localtest.me/admin/geraete/lifeline", { headers: { "x-forwarded-host": host } });
}

describe("GET /admin/geraete/lifeline", () => {
  it("antwortet auf einem fremden Host, ohne Sitzung und als Updater mit 404", async () => {
    expect((await GET(anfrage("feedback.localtest.me"))).status).toBe(404);
    sitzung = null;
    expect((await GET(anfrage())).status).toBe(404);
    sitzung = UPDATER_SITZUNG;
    expect((await GET(anfrage())).status).toBe(404);
  });

  it("liefert als Admin das Blatt „Fahrzeuge“ mit dem aktiven Fahrzeug und seinem Fahrzeugfunkgerät", async () => {
    const antwort = await GET(anfrage());
    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-disposition")).toBe('attachment; filename="fahrzeuge-lifeline-hub.xlsx"');
    expect(blattZellen(await mappenBytes(antwort))).toEqual([
      ["kennung", "herkunft", "funkrufname", "kennzeichen", "opta", "issi", "typ", "standort"],
      ["fz-1", "Einsatzbereit", "Rotkreuz Uelzen 11-83-1", "UE-RK 101", "4-83-1", "1234501", "RTW", "Wache Nord"],
    ]);
  });
});
