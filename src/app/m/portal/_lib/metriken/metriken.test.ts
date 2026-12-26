import { afterEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import { metrikPort, metrikServer } from "./server";
import { sammleMetriken } from "./sammeln";

describe("metrikPort", () => {
  it("ist aus ohne Variable und bei Unsinn", () => {
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(metrikPort({})).toBeNull();
    expect(metrikPort({ SUITE_METRIKEN_PORT: " " })).toBeNull();
    expect(metrikPort({ SUITE_METRIKEN_PORT: "abc" })).toBeNull();
    expect(metrikPort({ SUITE_METRIKEN_PORT: "70000" })).toBeNull();
    expect(metrikPort({ SUITE_METRIKEN_PORT: "9464" })).toBe(9464);
    fehler.mockRestore();
  });
});

describe("metrikServer", () => {
  let schliessen: (() => void) | undefined;
  afterEach(() => schliessen?.());

  it("antwortet nur auf GET /metrics", async () => {
    const server = metrikServer(() => "x 1\n");
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    schliessen = () => server.close();
    const basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ok = await fetch(`${basis}/metrics`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/plain");
    expect(await ok.text()).toBe("x 1\n");
    expect((await fetch(`${basis}/`)).status).toBe(404);
    expect((await fetch(`${basis}/metrics`, { method: "POST" })).status).toBe(404);
  });
});

describe("sammleMetriken", () => {
  it("lässt eine gescheiterte Quelle aus und meldet sie", () => {
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    const reihen = sammleMetriken(new Date(), [
      { name: "gut", lesen: () => [{ name: "a", hilfe: "", typ: "gauge", werte: [{ labels: {}, wert: 1 }] }] },
      { name: "kaputt", lesen: () => { throw new Error("weg"); } },
    ]);
    expect(reihen.find((r) => r.name === "a")).toBeDefined();
    expect(reihen.find((r) => r.name === "einsatzbereit_metriken_fehler")?.werte).toEqual([
      { labels: { quelle: "gut" }, wert: 0 },
      { labels: { quelle: "kaputt" }, wert: 1 },
    ]);
    fehler.mockRestore();
  });
});
