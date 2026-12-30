import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { migriereModule } from "@/core/test-datenbank";

const DIR = "./.data/kommplan-actions-teilen-test";
let nutzer: { id: string; name: string; groups: string[] } | null = null;
vi.mock("@/core/auth", () => ({ auth: async () => (nutzer ? { user: nutzer } : null) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "kommplan.localtest.me" }) }));
const verzeichnis = vi.hoisted(() => ({ search: vi.fn(), list: vi.fn() }));
vi.mock("@/core/directory", () => ({ getDirectory: () => verzeichnis }));
beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("kommplan");
  nutzer = null;
  verzeichnis.search.mockReset().mockResolvedValue({ status: "unconfigured", people: [] });
  verzeichnis.list.mockReset().mockResolvedValue({ status: "unconfigured", people: [] });
});
afterEach(() => { vi.useRealTimers(); });
const ANNA = { id: "u-anna", name: "Anna", groups: ["kommplan-nutzer"] };
const CHEFIN = { id: "u-chefin", name: "Chefin", groups: ["kommplan-admin"] };
const IM_VERZEICHNIS = { status: "ok", people: [{ userId: "u-carla", name: "Carla", email: "carla@example.test" }] };
const BODO = { id: "u-bodo", name: "Bodo", groups: ["kommplan-nutzer"] };

async function annasPlan(): Promise<string> {
  nutzer = ANNA;
  const { legePlanAnAction } = await import("./plan");
  const r = await legePlanAnAction({ titel: "Annas", typ: "kommunikationsplan", anlass: "", datum: null });
  if (!r.ok) throw new Error(r.fehler);
  return r.id;
}

describe("Actions Teilen und Einladen", () => {
  it("anonym und ohne Zugangsgruppe: Forbidden", async () => {
    const a = await import("./teilen");
    await expect(a.teileInOrganisationAction("x")).rejects.toThrow("Forbidden");
    nutzer = { ...BODO, groups: ["andere"] };
    await expect(a.suchePersonenAction("x", "bo")).rejects.toThrow("Forbidden");
  });
  it("teilen, suchen, einladen, entfernen — als Eigentümer ohne Adminrecht und ohne Verzeichnis", async () => {
    const id = await annasPlan();
    const { getDb } = await import("../_db/client");
    const { merkePerson } = await import("../_lib/mitglieder");
    merkePerson(getDb(), "u-bodo", "Bodo");
    const a = await import("./teilen");
    nutzer = BODO;
    expect(await a.suchePersonenAction(id, "bo")).toEqual([]);
    expect(verzeichnis.search).not.toHaveBeenCalled();
    expect(await a.ladeMitgliederAction(id)).toBeNull();
    nutzer = ANNA;
    expect(await a.teileInOrganisationAction(id)).toEqual({ ok: true, mitglieder: [] });
    expect(await a.suchePersonenAction(id, "b")).toEqual([]);
    expect(verzeichnis.search).not.toHaveBeenCalled();
    expect(await a.suchePersonenAction(id, "bo")).toEqual([{ nutzer: "u-bodo", name: "Bodo", email: null }]);
    expect(await a.ladeEinAction({ planId: id, nutzer: "u-bodo" })).toMatchObject({ ok: true, mitglieder: [{ nutzer: "u-bodo" }] });
    expect(verzeichnis.search).not.toHaveBeenCalled();
    expect(verzeichnis.list).not.toHaveBeenCalled();
    expect(await a.ladeMitgliederAction(id)).toMatchObject([{ nutzer: "u-bodo", name: "Bodo" }]);
    // Bodo bearbeitet jetzt, verwaltet aber nicht.
    nutzer = BODO;
    const { speichereAngabenAction } = await import("./plan");
    expect(await speichereAngabenAction({ id, version: 1, angaben: { titel: "Von Bodo", typ: "kommunikationsplan", anlass: "", datum: null } })).toMatchObject({ ok: true });
    expect(await a.entferneMitgliedAction({ planId: id, nutzer: "u-bodo" })).toMatchObject({ ok: false });
    nutzer = ANNA;
    expect(await a.entferneMitgliedAction({ planId: id, nutzer: "u-bodo" })).toEqual({ ok: true, mitglieder: [] });
  });
  it("ohne Adminrecht: keine E-Mail, niemand Modulfremdes, kein Treffer über die Kennung, keine Einladung (IDA-513)", async () => {
    const id = await annasPlan();
    const { getDb } = await import("../_db/client");
    const { merkePerson } = await import("../_lib/mitglieder");
    merkePerson(getDb(), "u-bodo", "Bodo");
    verzeichnis.search.mockResolvedValue(IM_VERZEICHNIS);
    verzeichnis.list.mockResolvedValue(IM_VERZEICHNIS);
    const a = await import("./teilen");
    await a.teileInOrganisationAction(id);
    expect(await a.suchePersonenAction(id, "ca")).toEqual([]);
    expect(await a.suchePersonenAction(id, "u-bo")).toEqual([]);
    expect(await a.suchePersonenAction(id, "bo")).toEqual([{ nutzer: "u-bodo", name: "Bodo", email: null }]);
    expect(await a.ladeEinAction({ planId: id, nutzer: "u-carla" })).toMatchObject({ ok: false, fehler: expect.stringContaining("unbekannt") });
    expect(verzeichnis.search).not.toHaveBeenCalled();
    expect(verzeichnis.list).not.toHaveBeenCalled();
  });
  it("Modul-Admin: sucht an einem geteilten Plan im Verzeichnis und lädt daraus ein, an einem privaten nicht", async () => {
    const id = await annasPlan();
    verzeichnis.search.mockResolvedValue(IM_VERZEICHNIS);
    verzeichnis.list.mockResolvedValue(IM_VERZEICHNIS);
    const a = await import("./teilen");
    nutzer = CHEFIN;
    expect(await a.suchePersonenAction(id, "ca")).toEqual([]);
    expect(verzeichnis.search).not.toHaveBeenCalled();
    nutzer = ANNA;
    await a.teileInOrganisationAction(id);
    nutzer = CHEFIN;
    expect(await a.suchePersonenAction(id, "ca")).toEqual([{ nutzer: "u-carla", name: "Carla", email: "carla@example.test" }]);
    expect(verzeichnis.search).toHaveBeenCalledWith("ca", 20);
    expect(await a.ladeEinAction({ planId: id, nutzer: "u-carla" })).toMatchObject({ ok: true, mitglieder: [{ nutzer: "u-carla" }] });
  });
  it("die Suche ist je Person begrenzt, auch über mehrere Pläne; danach geht sie wieder", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    nutzer = { ...ANNA, id: "u-viel" };
    const { legePlanAnAction } = await import("./plan");
    const ids: string[] = [];
    for (const titel of ["Eins", "Zwei"]) {
      const r = await legePlanAnAction({ titel, typ: "kommunikationsplan", anlass: "", datum: null });
      if (!r.ok) throw new Error(r.fehler);
      ids.push(r.id);
    }
    const a = await import("./teilen");
    for (let i = 0; i < 60; i++) expect(await a.suchePersonenAction(ids[i % 2], "bo")).toEqual([]);
    expect(await a.suchePersonenAction(ids[0], "bo")).toBeNull();
    expect(await a.suchePersonenAction(ids[1], "bo")).toBeNull();
    vi.setSystemTime(Date.now() + 60_001);
    expect(await a.suchePersonenAction(ids[0], "bo")).toEqual([]);
  });
  it("ein Verzeichnis, das wirft, nimmt keine Action mit", async () => {
    const id = await annasPlan();
    const a = await import("./teilen");
    await a.teileInOrganisationAction(id);
    nutzer = CHEFIN;
    verzeichnis.search.mockRejectedValue(new Error("weg"));
    verzeichnis.list.mockRejectedValue(new Error("weg"));
    expect(await a.suchePersonenAction(id, "ca")).toEqual([]);
    expect(await a.ladeEinAction({ planId: id, nutzer: "u-carla" })).toMatchObject({ ok: false, fehler: expect.stringContaining("unbekannt") });
  });
});
