import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase } from "@/core/db";
import { ablehnungenZuruecksetzen, AUDIT_ABLEHNUNGEN_ANONYM_PRO_STUNDE as ANONYM, AUDIT_ABLEHNUNGEN_JE_KENNUNG_PRO_STUNDE as JE_KENNUNG } from "./drossel";
import { kappeAnonymeAblehnungen } from "./retention";
import { auditDelivery, auditDenied, auditEvent } from "./server";
import { queryAuditEvents } from "./storage";

let dir: string;
let central: Database.Database;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "audit-ablehnung-"));
  vi.stubEnv("DATA_DIR", dir);
  central = openModuleDatabase(join(dir, "audit.db"));
  migrate(drizzle(central), { migrationsFolder: "src/core/audit/_db/migrations" });
  ablehnungenZuruecksetzen();
});
afterEach(() => { vi.useRealTimers(); central.close(); rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });

const zahl = (where: string) => (central.prepare(`SELECT count(*) n FROM audit_events WHERE ${where}`).get() as { n: number }).n;
const person = (id: string) => ({ kind: "user" as const, id });

describe("Grenze hinter auditDenied (IDA-506)", () => {
  it("viele anonyme Ablehnungen: das Budget einzeln, dann genau eine Markierung", () => {
    for (let i = 0; i < 1_000; i++) auditDenied("radio");
    expect(zahl("object_type = 'access'")).toBe(ANONYM);
    expect(zahl("object_type = 'access_throttled'")).toBe(1);
    expect(zahl("1=1")).toBe(ANONYM + 1);
  });

  it("jedes Modul hat sein eigenes Fenster, und nach einer Stunde beginnt ein neues", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let i = 0; i < 100; i++) auditDenied("radio");
    auditDenied("lagerbuch");
    expect(zahl("module = 'lagerbuch' AND object_type = 'access'")).toBe(1);
    vi.setSystemTime(Date.now() + 60 * 60_000);
    auditDenied("radio");
    expect(zahl("module = 'radio' AND object_type = 'access'")).toBe(ANONYM + 1);
  });

  it("angemeldete Personen: je Person und Modul begrenzt, die Markierung nennt die Person", () => {
    for (let i = 0; i < 200; i++) auditDenied("aufgaben", person("a"));
    auditDenied("aufgaben", person("b"));
    auditDenied("fahrzeuge", person("a"));
    const je = (id: string, modul: string) => zahl(`json_extract(actor, '$.id') = '${id}' AND module = '${modul}'`);
    expect(je("a", "aufgaben")).toBe(JE_KENNUNG + 1);
    expect(je("b", "aufgaben")).toBe(1);
    expect(je("a", "fahrzeuge")).toBe(1);
    expect(queryAuditEvents({ actorId: "a", objectType: "access_throttled" }).events).toHaveLength(1);
  });

  it("eine anonyme Flut verdeckt weder angemeldete Ablehnungen noch andere Ereignisse", () => {
    for (let i = 0; i < 100; i++) auditDenied("radio");
    auditDenied("radio", person("a"));
    auditEvent({ module: "radio", action: "sign_in", objectType: "session", result: "success", origin: "server" });
    expect(zahl("json_extract(actor, '$.id') = 'a'")).toBe(1);
    expect(zahl("action = 'sign_in'")).toBe(1);
  });

  it.each([401, 403])("eine abgelehnte Auslieferung (%i) schreibt eine Zeile, viele bleiben begrenzt", async (status) => {
    const abruf = () => auditDelivery("files", "download", "share_file", { kind: "anonymous" }, (target) => { target("freigabe"); return new Response(null, { status }); });
    await abruf();
    const { events } = queryAuditEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "access_denied", objectType: "share_file", result: "denied" });
    expect(events[0].objectRef).toMatch(/^sha256:/);
    for (let i = 0; i < 100; i++) await abruf();
    expect(zahl("1=1")).toBe(ANONYM + 1);
  });
});

describe("kappeAnonymeAblehnungen", () => {
  it("entfernt nur die ältesten anonymen Ablehnungen und meldet es", () => {
    const warnung = vi.spyOn(console, "warn").mockImplementation(() => {});
    auditEvent({ module: "files", action: "download", objectType: "share_file", result: "success", origin: "server" });
    auditDenied("files", person("a"));
    for (let i = 0; i < 5; i++) auditDenied("files", undefined, `ablehnung_${i}`);
    central.exec("UPDATE audit_events SET occurred_at = 1000 + rowid");
    expect(kappeAnonymeAblehnungen(2)).toBe(3);
    const uebrig = (central.prepare("SELECT object_type t FROM audit_events ORDER BY occurred_at").all() as { t: string }[]).map((z) => z.t);
    expect(uebrig).toEqual(["share_file", "access", "ablehnung_3", "ablehnung_4"]);
    expect(warnung).toHaveBeenCalledTimes(1);
    expect(kappeAnonymeAblehnungen(2)).toBe(0);
    expect(warnung).toHaveBeenCalledTimes(1);
    warnung.mockRestore();
  });
});
