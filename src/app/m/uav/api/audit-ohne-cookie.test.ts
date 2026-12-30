import { beforeEach, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { queryAuditEvents } from "@/core/audit/storage";
import { migriereModule } from "@/core/test-datenbank";
import { SID_COOKIE } from "../_lib/sitzung";
import { POST as abmeldung } from "./abmeldung/route";
import { GET as progress } from "./progress/route";
import { POST as sync } from "./sync/route";

const DIR = "./.data/uav-audit-ohne-cookie-test";
const HOST = "uav-training.iuk-ue.de";
vi.mock("@/core/auth", () => ({ auth: async () => null }));

beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR; process.env.SUITE_HOST_UAV = HOST;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("uav");
});

const req = (method: string, cookie?: string) => new Request("http://x/api", { method, headers: { host: HOST, ...(cookie ? { cookie } : {}) } });
const zeilen = () => queryAuditEvents({ module: "uav" }).events;

/** IDA-506: öffentliche Wege schreiben für Unbekannte ohne Cookie nichts, die Antwort bleibt gleich. */
it("ohne Cookie keine Zeile", async () => {
  expect((await progress(req("GET"))).status).toBe(401);
  expect((await sync(req("POST"))).status).toBe(401);
  expect((await abmeldung(req("POST"))).status).toBe(200);
  expect(zeilen()).toEqual([]);
});

it("ein ungültiges Cookie: die Ablehnung zählt, die Abmeldung ohne Sitzung nicht", async () => {
  const cookie = `${SID_COOKIE}=unbekannt`;
  await progress(req("GET", cookie));
  await abmeldung(req("POST", cookie));
  expect(zeilen().map((z) => z.action)).toEqual(["access_denied"]);
});
