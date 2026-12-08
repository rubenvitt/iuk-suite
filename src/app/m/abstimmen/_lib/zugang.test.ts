import { describe, expect, it } from "vitest";
import { darfVerwalten, hatAbstimmenZugang } from "./zugang";

describe("darfVerwalten", () => {
  it("Besitzer:in darf", () => {
    expect(darfVerwalten({ sub: "a", istAdmin: false, name: null }, "a")).toBe(true);
  });
  it("Fremde ohne Admin-Recht dürfen nicht", () => {
    expect(darfVerwalten({ sub: "a", istAdmin: false, name: null }, "b")).toBe(false);
  });
  it("Modul-Admins dürfen fremden Besitz verwalten", () => {
    expect(darfVerwalten({ sub: "a", istAdmin: true, name: "A" }, "b")).toBe(true);
  });
});

describe("hatAbstimmenZugang", () => {
  const ENV = { ADMIN_GROUP: "suite-admins" };
  it("über Nutzer- oder Admin-Gruppe, nicht über den Suite-Admin allein", () => {
    expect(hatAbstimmenZugang(["abstimmen-nutzer"], ENV)).toBe(true);
    expect(hatAbstimmenZugang(["abstimmen-admin"], ENV)).toBe(true);
    expect(hatAbstimmenZugang(["suite-admins"], ENV)).toBe(false);
    expect(hatAbstimmenZugang(null, ENV)).toBe(false);
  });
});
