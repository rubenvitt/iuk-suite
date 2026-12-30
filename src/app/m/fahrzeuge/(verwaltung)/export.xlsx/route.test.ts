import { beforeEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { migriereModule } from "@/core/test-datenbank";
import { blattnamen, mappenBytes, zeichenketten } from "@/core/export/test-mappe";

const DIR = "./.data/fahrzeuge-export-test";
const HOST = "fahrzeuge.iuk-ue.de";
let gruppen: string[] | null = null;
vi.mock("@/core/auth", () => ({ auth: async () => (gruppen ? { user: { id: "sub-1", name: "Leser", email: null, groups: gruppen } } : null) }));

beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  process.env.SUITE_HOST_FAHRZEUGE = HOST;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("fahrzeuge");
  gruppen = null;
});

const get = (host = HOST) => new Request("http://x/export.xlsx", { headers: { host } });

describe("GET /export.xlsx (Fahrzeuge)", () => {
  it("ohne Anmeldung, ohne Gruppe oder auf fremdem Host → 404", async () => {
    const { GET } = await import("./route");
    expect((await GET(get())).status).toBe(404);
    gruppen = ["lagerbuch-nutzer"];
    expect((await GET(get())).status).toBe(404);
    gruppen = ["fahrzeuge-nutzer"];
    expect((await GET(get("lagerbuch.iuk-ue.de"))).status).toBe(404);
  });

  it("mit Zugang → Mappe mit allen Fahrzeugen, auch außer Dienst", async () => {
    gruppen = ["fahrzeuge-nutzer"];
    const { getDb } = await import("../../_db/client");
    const { setzeAktiv, speichereFahrzeug } = await import("../../_lib/daten");
    const { fahrzeugEingabe } = await import("../../_lib/eingabe");
    const neu = (funkrufname: string, kennzeichen: string) => speichereFahrzeug(getDb(), null, fahrzeugEingabe.parse({
      art: "fahrzeug", typ: "KdoW", funkrufname, funkkenner: "", kennzeichen, standort: "Uelzen", bemerkung: "", aktiv: true,
    }));
    neu("Rotkreuz Uelzen 40-10-1", "UE-RK 131");
    setzeAktiv(getDb(), neu("Rotkreuz Uelzen 40-10-2", "UE-RK 133").id, false);

    const { GET } = await import("./route");
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="fahrzeuge-\d{4}-\d{2}-\d{2}\.xlsx"$/);
    const bytes = await mappenBytes(res);
    expect(blattnamen(bytes)).toEqual(["Fahrzeuge"]);
    const texte = zeichenketten(bytes);
    expect(texte.slice(0, 3)).toEqual(["Funkrufname", "Funkkenner", "Kennzeichen"]);
    expect(texte).toEqual(expect.arrayContaining(["UE-RK 131", "UE-RK 133", "außer Dienst"]));
  });
});
