import { describe, expect, it } from "vitest";
import { neujahrsJahr } from "@/app/m/portal/_lib/neujahr";

describe("neujahrsJahr", () => {
  it("grüßt vom 31.12. bis 2.1. mit dem neuen Jahr", () => {
    expect(neujahrsJahr(new Date("2026-12-31T10:00:00+01:00"))).toBe(2027);
    expect(neujahrsJahr(new Date("2027-01-01T00:30:00+01:00"))).toBe(2027);
    expect(neujahrsJahr(new Date("2027-01-02T23:30:00+01:00"))).toBe(2027);
  });
  it("schweigt sonst", () => {
    expect(neujahrsJahr(new Date("2026-12-30T12:00:00+01:00"))).toBeNull();
    expect(neujahrsJahr(new Date("2027-01-03T00:00:00+01:00"))).toBeNull();
    expect(neujahrsJahr(new Date("2026-07-01T12:00:00+02:00"))).toBeNull();
  });
  it("rechnet in der Suite-Zone, nicht in UTC", () => {
    // 30.12. 23:30 UTC ist in Berlin schon der 31.12.
    expect(neujahrsJahr(new Date("2026-12-30T23:30:00Z"))).toBe(2027);
    expect(neujahrsJahr(new Date("2027-01-02T23:30:00Z"))).toBeNull();
  });
});
