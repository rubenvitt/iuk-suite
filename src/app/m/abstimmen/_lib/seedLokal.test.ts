import { afterEach, describe, expect, it } from "vitest";
import { ergebnisFuer, lesbareCodes, wahlenFuer } from "./wahl/abfragen";
import { DEMO_AUSGEZAEHLT, DEMO_OFFEN, seedLokalAbstimmen } from "./seedLokal";
import { testDb } from "./testDb";

const vorher = process.env.AUTH_SECRET;
afterEach(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });

const ADMIN = { sub: "x", name: null, istAdmin: true };

describe("seedLokalAbstimmen", () => {
  it("legt eine offene und eine ausgezählte Wahl an, idempotent", async () => {
    process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen";
    const db = testDb();
    await seedLokalAbstimmen(db);
    await seedLokalAbstimmen(db);
    const liste = wahlenFuer(db, ADMIN);
    expect(liste.map((w) => [w.titel, w.status]).sort()).toEqual([[DEMO_AUSGEZAEHLT, "ausgezaehlt"], [DEMO_OFFEN, "offen"]].sort());
    const offen = liste.find((w) => w.titel === DEMO_OFFEN)!;
    expect((await lesbareCodes(db, offen.id)).filter((c) => c.code)).toHaveLength(10);
    const fertig = liste.find((w) => w.titel === DEMO_AUSGEZAEHLT)!;
    expect(ergebnisFuer(db, fertig.id)).toMatchObject({ abgegeben: 5, zeilen: [{ ja: 3, nein: 1, enthaltung: 1, gewaehlt: true }] });
  });

  it("ohne AUTH_SECRET legt er nichts an", async () => {
    delete process.env.AUTH_SECRET;
    const db = testDb();
    expect(await seedLokalAbstimmen(db)).toEqual(["abstimmen: AUTH_SECRET fehlt, keine Demo-Wahlen angelegt"]);
    expect(wahlenFuer(db, ADMIN)).toEqual([]);
  });
});
