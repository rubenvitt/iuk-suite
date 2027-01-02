import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ db: null as unknown as import("./testDb").TestDb, hiorg: vi.fn() }));
vi.mock("../_db/client", () => ({ getDb: () => t.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/core/auth", () => ({ auth: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({ bereitgestellteFahrzeuge: () => ({ fahrzeuge: [] }) }));
vi.mock("./lagerbuchLauf", () => ({ lagerbuchAbgleichen: vi.fn() }));
vi.mock("@/app/m/lagerbuch/_lib/bereitstellung", () => ({
  hiorgIdAusWartung: t.hiorg,
  bereitgestellteGeraete: () => ["a", "b"].map((id) => ({
    id, typ: "objekt", name: `Gerät ${id}`, einheit: { name: "Lager", typ: "lager", fahrzeugId: null }, fachLabel: null, hiorgId: null, aktiv: true, mtkFaellig: null,
  })),
}));

import { geraet } from "../_db/schema";
import { START } from "./startbestand";
import { testDb } from "./testDb";
import { lagerbuchUebernehmenVorgang } from "./vorgaenge";

const VERWALTER = { viewer: { id: "sub-technik", name: "Verwalter Technik", groups: ["wartung-nutzer"] }, rechte: { admin: false, gruppen: [START.gruppe.technik] } } as unknown as Parameters<typeof lagerbuchUebernehmenVorgang>[0];
const ZIEL = { gruppeId: START.gruppe.technik, artId: START.art.heizung };
const akten = () => t.db.select().from(geraet).all();

beforeEach(() => { t.db = testDb(); t.hiorg.mockReset(); });

describe("Geräte aus dem Lagerbuch bestätigen (IDA-559)", () => {
  it("nur in eine Gruppe, die man verwaltet", async () => {
    expect(await lagerbuchUebernehmenVorgang(VERWALTER, { ids: ["a"], ...ZIEL, gruppeId: START.gruppe.iuk }))
      .toMatchObject({ ok: false, feldFehler: { gruppeId: "Diese Gruppe verwaltest du nicht." } });
    expect(akten()).toEqual([]);
  });

  it("ein einzelnes Gerät samt Nachträgen; die HiOrg-ID geht ins Lagerbuch", async () => {
    const r = await lagerbuchUebernehmenVorgang(VERWALTER, { ids: ["a"], ...ZIEL, hersteller: "Muster", typ: "M1", seriennr: "S-1", hiorgId: "123K1" });
    expect(r).toEqual({ ok: true, id: akten()[0].id });
    expect(akten()[0]).toMatchObject({ lagerbuchId: "a", hersteller: "Muster", typ: "M1", seriennr: "S-1" });
    expect(t.hiorg).toHaveBeenCalledExactlyOnceWith("a", "123K1");
  });

  it("nimmt das Lagerbuch die HiOrg-ID nicht an, entsteht keine Akte", async () => {
    t.hiorg.mockImplementation(() => { throw new Error("Lagerbuch weg"); });
    await expect(lagerbuchUebernehmenVorgang(VERWALTER, { ids: ["a"], ...ZIEL, hiorgId: "123K1" })).rejects.toThrow("Lagerbuch weg");
    expect(akten()).toEqual([]);
  });

  it("mehrere auf einmal, aber ohne Nachträge; ein zweites Mal geht keins", async () => {
    expect(await lagerbuchUebernehmenVorgang(VERWALTER, { ids: ["a", "b"], ...ZIEL, seriennr: "S-1" })).toMatchObject({ ok: false });
    expect(await lagerbuchUebernehmenVorgang(VERWALTER, { ids: ["a", "b"], ...ZIEL })).toEqual({ ok: true });
    expect(await lagerbuchUebernehmenVorgang(VERWALTER, { ids: ["b"], ...ZIEL })).toMatchObject({ ok: false, fehler: expect.stringContaining("schon bestätigt") });
    expect(akten()).toHaveLength(2);
  });
});
