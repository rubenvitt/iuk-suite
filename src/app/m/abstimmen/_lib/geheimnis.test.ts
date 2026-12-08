import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serverSchluessel } from "./geheimnis";

const vorher = process.env.AUTH_SECRET;
beforeEach(() => { process.env.AUTH_SECRET = "test-geheimnis-fuer-abstimmen"; });
afterEach(() => { if (vorher === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = vorher; });

describe("serverSchluessel", () => {
  it("gleicher Zweck liefert gleiche Bytes, Länge 32", async () => {
    const a = await serverSchluessel("code-hash");
    const b = await serverSchluessel("code-hash");
    expect(a).toHaveLength(32);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
  it("verschiedene Zwecke liefern verschiedene Bytes", async () => {
    const [h, l, g] = await Promise.all(["code-hash", "code-lesbar", "geheimlink"].map((z) => serverSchluessel(z as "code-hash")));
    expect(Buffer.from(h).equals(Buffer.from(l))).toBe(false);
    expect(Buffer.from(h).equals(Buffer.from(g))).toBe(false);
    expect(Buffer.from(l).equals(Buffer.from(g))).toBe(false);
  });
  it("wirft ohne AUTH_SECRET", async () => {
    delete process.env.AUTH_SECRET;
    await expect(serverSchluessel("code-hash")).rejects.toThrow(/AUTH_SECRET/);
  });
});
