import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stand = vi.hoisted(() => ({ konto: null as string | null, kekse: {} as Record<string, string>, sitzung: "" }));
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/core/auth", () => ({ auth }));
vi.mock("next/headers", () => ({
  cookies: async () => {
    const alle: Record<string, string> = { ...stand.kekse, ...(stand.konto ? { [stand.sitzung]: "x" } : {}) };
    return {
      get: (n: string) => (alle[n] ? { name: n, value: alle[n] } : undefined),
      getAll: () => Object.entries(alle).map(([name, value]) => ({ name, value })),
    };
  },
}));

import { stelleHelferSitzungAus } from "@/core/helferlink/sitzung";
import { GET } from "@/app/api/auth/person/route";
import { KARTEN_COOKIES, personMarkeAusAnfrage } from "./person";

beforeEach(() => {
  stand.konto = null;
  stand.kekse = {};
  stand.sitzung = "authjs.session-token";
  auth.mockReset().mockImplementation(async () => (stand.konto ? { user: { id: stand.konto } } : null));
});

describe("Marke der Person (IDA-509)", () => {
  it("ist je Konto fest, verschieden und nennt die Kennung nicht", async () => {
    stand.konto = "sub-a";
    const a = await personMarkeAusAnfrage();
    expect(a).toMatch(/^k-[0-9a-f]{16}$/);
    expect(await personMarkeAusAnfrage()).toBe(a);
    stand.konto = "sub-b";
    expect(await personMarkeAusAnfrage()).not.toBe(a);
  });

  it("nimmt ohne Konto die Zugangskarte, gleich über neue Sitzungen derselben Karte", async () => {
    for (const name of KARTEN_COOKIES) {
      stand.kekse = { [name]: await stelleHelferSitzungAus("g", "karte-1", 60) };
      const eins = await personMarkeAusAnfrage();
      expect(eins).toMatch(/^h-[0-9a-f]{16}$/);
      stand.kekse = { [name]: await stelleHelferSitzungAus("g", "karte-1", 600) };
      expect(await personMarkeAusAnfrage()).toBe(eins);
      stand.kekse = { [name]: await stelleHelferSitzungAus("g", "karte-2", 60) };
      expect(await personMarkeAusAnfrage()).not.toBe(eins);
    }
  });

  it("kennt die Cookies unter den Namen, die die Module setzen", () => {
    const quellen = ["lagerbuch/_lib/helferSitzung", "radio/_lib/ausleihSitzung", "verpflegung/_lib/helfer", "fahrzeuge/_lib/technik/sitzung"];
    expect(quellen.map((q) => /export const \w+_COOKIE = "([^"]+)"/.exec(readFileSync(`src/app/m/${q}.ts`, "utf8"))?.[1]))
      .toEqual([...KARTEN_COOKIES]);
  });

  it("Konto geht vor Karte; ohne beides und bei Müll ist sie leer", async () => {
    stand.kekse = { [KARTEN_COOKIES[0]]: "kein-jwt" };
    expect(await personMarkeAusAnfrage()).toBe("");
    stand.konto = "sub-a";
    expect(await personMarkeAusAnfrage()).toMatch(/^k-/);
  });

  it("erkennt die Sitzung auch gestückelt und mit `__Secure-`; ohne Sitzungscookie fragt sie `auth()` nicht", async () => {
    stand.konto = "sub-a";
    for (stand.sitzung of ["__Secure-authjs.session-token", "__Secure-authjs.session-token.0", "authjs.session-token.0"])
      expect(await personMarkeAusAnfrage()).toMatch(/^k-/);
    stand.konto = null;
    auth.mockClear();
    expect(await personMarkeAusAnfrage()).toBe("");
    expect(auth).not.toHaveBeenCalled();
  });

  it("die Route antwortet mit derselben Marke, nie aus dem Zwischenspeicher", async () => {
    stand.konto = "sub-a";
    const r = await GET();
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ person: await personMarkeAusAnfrage() });
  });
});
