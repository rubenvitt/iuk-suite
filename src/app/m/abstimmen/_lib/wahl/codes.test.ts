import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ZUGANG_ALPHABET } from "@/core/helferlink/code";
import { hashWahlcode, neuerWahlcode, normalisiereWahlcode, oeffneCode, verschliesseCode } from "./codes";

describe("Wahlcodes", () => {
  it("neuer Code: 12 Zeichen aus dem Alphabet, gruppiert XXXX-XXXX-XXXX", () => {
    const c = neuerWahlcode();
    expect(c).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    for (const z of c.replace(/-/g, "")) expect(ZUGANG_ALPHABET).toContain(z);
    expect(normalisiereWahlcode(c)).toBe(c);
  });
  it("1000 Codes eindeutig", () => {
    expect(new Set(Array.from({ length: 1000 }, neuerWahlcode)).size).toBe(1000);
  });
  it("normalisiert Kleinbuchstaben, Leerzeichen, Bindestriche und verwechselbare Zeichen", () => {
    expect(normalisiereWahlcode("k7qm 3xrp-9tdo")).toBe("K7QM-3XRP-9TD0");
    expect(normalisiereWahlcode("  i1lo-abcd-efgh ")).toBe("1110-ABCD-EFGH");
  });
  it("falsche Länge oder fremde Zeichen → null", () => {
    expect(normalisiereWahlcode("K7QM-3XRP-9TD")).toBeNull();
    expect(normalisiereWahlcode("K7QM-3XRP-9TD00")).toBeNull();
    expect(normalisiereWahlcode("K7QM-3XRP-9TDU")).toBeNull();
    expect(normalisiereWahlcode("K7QM_3XRP!9TD0")).toBeNull();
    expect(normalisiereWahlcode("")).toBeNull();
  });
  it("nicht druckbares oder Nicht-ASCII → null (auch wenn toUpperCase es abbilden würde)", () => {
    expect(normalisiereWahlcode("K7QM-3XRP-9TDß")).toBeNull(); // ß → SS
    expect(normalisiereWahlcode("ﬃ7QM-3XRP-9TD")).toBeNull(); // ﬃ → FFI
    expect(normalisiereWahlcode("K7QM\t3XRP-9TD0")).toBeNull();
    expect(normalisiereWahlcode("K7QM\u00a03XRP-9TD0")).toBeNull();
    expect(normalisiereWahlcode("K7QM 3XRP 9TD0")).toBe("K7QM-3XRP-9TD0");
  });
  it("Hash: HMAC hex über die normalisierte Form", () => {
    const k = randomBytes(32);
    const h = hashWahlcode("K7QM-3XRP-9TD0", k);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashWahlcode("k7qm3xrp9tdo", k)).toBe(h);
    expect(hashWahlcode("K7QM-3XRP-9TD0", randomBytes(32))).not.toBe(h);
    expect(() => hashWahlcode("zu kurz", k)).toThrow();
  });
  it("verschlüsselt lesbar und rund", () => {
    const k = randomBytes(32);
    const c = neuerWahlcode();
    const chiffre = verschliesseCode(c, k);
    expect(chiffre).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(chiffre).not.toContain(c.replace(/-/g, ""));
    expect(oeffneCode(chiffre, k)).toBe(c);
    expect(verschliesseCode(c, k)).not.toBe(chiffre);
  });
  it("anderer Schlüssel → wirft", () => {
    const chiffre = verschliesseCode(neuerWahlcode(), randomBytes(32));
    expect(() => oeffneCode(chiffre, randomBytes(32))).toThrow();
    expect(() => oeffneCode("kaputt", randomBytes(32))).toThrow();
  });
});
