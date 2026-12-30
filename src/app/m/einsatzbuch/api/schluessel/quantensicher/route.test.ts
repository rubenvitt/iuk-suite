import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { migriereModule } from "@/core/test-datenbank";

const DIR = "./.data/einsatzbuch-api-quantensicher-test";
const HOST = "einsatzbuch.localtest.me";

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  rmSync(DIR, { recursive: true, force: true });
  process.env.DATA_DIR = DIR;
  delete process.env.SUITE_HOST_EINSATZBUCH;
  delete process.env.EINSATZBUCH_SCHLUESSEL_KEK;
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
  migriereModule("einsatzbuch");
});

const req = (bearer?: string, host = HOST) =>
  new Request("http://x/api/schluessel/quantensicher", { method: "GET", headers: { host, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) } });

async function einRechner() {
  const { getDb } = await import("../../../_db/client");
  const { ENTWICKLUNGS_KEK } = await import("../../../_lib/schluessel/kek");
  const { richteRechnerEin } = await import("../../../_lib/anbindung/testHilfe");
  process.env.EINSATZBUCH_SCHLUESSEL_KEK = ENTWICKLUNGS_KEK;
  const db = getDb();
  const antwort = await richteRechnerEin(db, { jetzt: new Date(), env: { EINSATZBUCH_SCHLUESSEL_KEK: ENTWICKLUNGS_KEK } });
  return { db, antwort };
}

describe("GET /api/schluessel/quantensicher", () => {
  it("fremder Host → 404, ohne Token → 401", async () => {
    const { GET } = await import("./route");
    expect((await GET(req(undefined, "iuk-ue.de"))).status).toBe(404);
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("geraet_ungueltig");
  });

  it("liefert den ML-KEM-Teil zum Paar des Rechners, passend zu dessen schluesselId", async () => {
    const { antwort } = await einRechner();
    const { GET } = await import("./route");
    const { quantenteilAntwort } = await import("../../../_lib/anbindung/vertrag");
    const res = await GET(req(antwort.geraeteToken));
    expect(res.status).toBe(200);
    const koerper = quantenteilAntwort.parse(await res.json());
    expect(koerper.schluesselId).toBe(antwort.schluesselId);
  });

  it("Paar ohne quantensicheren Teil → 404 quantenteil_fehlt", async () => {
    const { db, antwort } = await einRechner();
    const { schluesselpaar } = await import("../../../_db/schema");
    db.update(schluesselpaar).set({ mlkemOeffentlich: null, mlkemVerschluesselt: null }).run();
    const { GET } = await import("./route");
    const res = await GET(req(antwort.geraeteToken));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("quantenteil_fehlt");
  });
});
