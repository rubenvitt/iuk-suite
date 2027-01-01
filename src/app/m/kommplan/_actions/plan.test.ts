import { beforeEach, describe, expect, it, vi } from "vitest";
import { SEITE_VERALTET } from "@/core/formular/fehler";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { migriereModule } from "@/core/test-datenbank";

const DIR = "./.data/kommplan-actions-plan-test";
let gruppen: string[] | null = null;
vi.mock("@/core/auth", () => ({ auth: async () => (gruppen ? { user: { id: "u1", name: "Jana", groups: gruppen } } : null) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "kommplan.localtest.me" }) }));

beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("kommplan");
  gruppen = null;
});

const ANGABEN = { titel: "Übung", typ: "kommunikationsplan", anlass: "", datum: "2026-09-30" };

describe("Plan-Actions", () => {
  it("ohne Zugangsgruppe: Forbidden; mit ihr legt jede Person eigene private Pläne an", async () => {
    const { legePlanAnAction, speichereInhaltAction, ladeStandAction, speichereAngabenAction } = await import("./plan");
    const { ladeZeichenAction } = await import("./zeichen");
    gruppen = ["andere"];
    await expect(legePlanAnAction(ANGABEN)).rejects.toThrow("Forbidden");
    await expect(speichereInhaltAction({ id: "x", version: 1, inhalt: {} })).rejects.toThrow("Forbidden");
    await expect(ladeStandAction("x")).rejects.toThrow("Forbidden");
    await expect(ladeZeichenAction(["rezept:F.2.3"])).rejects.toThrow("Forbidden");
    gruppen = ["kommplan-nutzer"];
    const neu = await legePlanAnAction(ANGABEN);
    if (!neu.ok) throw new Error(neu.fehler);
    const { getDb } = await import("../_db/client");
    const { ladePlanLesend } = await import("../_lib/plaene");
    expect(ladePlanLesend(getDb(), neu.id)).toMatchObject({ sichtbarkeit: "privat", eigentuemer: "u1" });
    const { leererPlan } = await import("../_lib/plan/operationen");
    expect(await speichereInhaltAction({ id: neu.id, version: 1, inhalt: leererPlan() })).toMatchObject({ ok: true, version: 2 });
    expect(await ladeZeichenAction(["rezept:F.2.3"])).toBeTypeOf("object");
    // Ein geteilter Plan ohne Einladung bleibt für sie „weg" — Admins und Eigentümer bearbeiten ihn.
    const { seedLokalKommplan } = await import("../_lib/seedLokal");
    await seedLokalKommplan(getDb());
    expect(await speichereAngabenAction({ id: "beispiel-openr-2022-07-01", version: 1, angaben: ANGABEN })).toEqual({ ok: false, grund: "weg" });
    expect(await ladeStandAction("beispiel-openr-2022-07-01")).toBeNull();
  });
  it("jede exportierte Action prüft als ERSTE Anweisung den Bearbeitungs-Riegel (per POST direkt erreichbar)", () => {
    for (const datei of readdirSync("src/app/m/kommplan/_actions").filter((d) => d.endsWith(".ts") && !d.endsWith(".test.ts"))) {
      const quelle = readFileSync(`src/app/m/kommplan/_actions/${datei}`, "utf8");
      const actions = [...quelle.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s*(.*)/g)];
      expect(actions.length, datei).toBeGreaterThan(0);
      for (const [, name, erste] of actions) expect(erste, `${datei}: ${name}`).toMatch(/^(const viewer = )?await requireKommplan(Bearbeiten)?Aktion\(\);$/);
      expect(quelle.match(/export /g)?.length, `${datei}: nur Actions exportieren`).toBe(actions.length);
    }
  });
  it("ladeStandAction liefert den Serverstand, unbekannt oder ungültig ist null", async () => {
    gruppen = ["kommplan-admin"];
    const { ladeStandAction, legePlanAnAction } = await import("./plan");
    const neu = await legePlanAnAction(ANGABEN);
    if (!neu.ok) throw new Error(neu.fehler);
    expect(await ladeStandAction(neu.id)).toMatchObject({ version: 1, angaben: { titel: "Übung" } });
    expect(await ladeStandAction("gibt-es-nicht")).toBeNull();
    expect(await ladeStandAction({ id: 5 })).toBeNull();
  });
  it("anlegen, speichern, Konflikt — mit Audit-Akteur aus der Sitzung", async () => {
    gruppen = ["kommplan-admin"];
    const { legePlanAnAction, speichereAngabenAction, speichereInhaltAction } = await import("./plan");
    const neu = await legePlanAnAction(ANGABEN);
    if (!neu.ok) throw new Error(neu.fehler);
    const { leererPlan } = await import("../_lib/plan/operationen");
    expect(await speichereInhaltAction({ id: neu.id, version: 1, inhalt: leererPlan() })).toMatchObject({ ok: true, version: 2 });
    expect(await speichereInhaltAction({ id: neu.id, version: 1, inhalt: leererPlan() })).toMatchObject({ ok: false, grund: "konflikt" });
    expect(await speichereAngabenAction({ id: neu.id, version: 2, angaben: { ...ANGABEN, titel: "Neu" } })).toMatchObject({ ok: true, version: 3 });
    expect(await speichereInhaltAction({ id: 5, version: "x" })).toEqual({ ok: false, grund: "ungueltig", fehler: SEITE_VERALTET });
    const { getDb } = await import("../_db/client");
    const { sql } = await import("drizzle-orm");
    const akteure = getDb().all(sql`SELECT DISTINCT json_extract(actor, '$.id') AS id FROM audit_outbox WHERE object_type IN ('plan','plan_bearbeitung')`) as { id: string }[];
    expect(akteure).toEqual([{ id: "u1" }]);
  });
});
