import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

const t = vi.hoisted(() => ({ db: null as unknown as import("../_lib/testDb").TestDb }));
vi.mock("../_db/client", () => ({ getDb: () => t.db }));

import { bauServer } from "@/app/m/mcp/_lib/server";
import type { McpPerson } from "@/app/m/mcp/_lib/token";
import { tagInZone } from "../_lib/akte/heute";
import { speicherePruefung, speichereTechnik } from "../_lib/akte/daten";
import { setzeAktiv, speichereFahrzeug } from "../_lib/daten";
import { fahrzeugEingabe } from "../_lib/eingabe";
import { testDb } from "../_lib/testDb";
import { fahrzeugeMcp } from "./werkzeuge";

const person = (groups: string[]): McpPerson => ({ sub: "sub-1", name: "Helfer A", email: "helfer@example.org", groups });

async function verbinde(p: McpPerson) {
  const server = bauServer(p, [fahrzeugeMcp]);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  const namen = (await client.listTools()).tools.map((w) => w.name);
  const rufe = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { namen, rufe };
}
const json = <T = unknown>(r: CallToolResult) => JSON.parse((r.content[0] as { text: string }).text) as T;

let kdow: string;
let rtw: string;

beforeEach(() => {
  t.db = testDb();
  const neu = (typ: string, funkrufname: string, funkkenner: string, kennzeichen: string) => speichereFahrzeug(t.db, null, fahrzeugEingabe.parse({
    art: "fahrzeug", typ, funkrufname, funkkenner, kennzeichen, standort: "Uelzen", bemerkung: "", aktiv: true,
  })).id;
  kdow = neu("KdoW", "Rotkreuz Uelzen 40-10-1", "40-10-1", "UE-RK 131");
  rtw = neu("RTW", "Rotkreuz Uelzen 40-83-1", "40-83-1", "UE-RK 140");
  speichereTechnik(t.db, kdow, {
    modell: "Audi Q5", baujahr: 2021, laengeCm: 468, breiteCm: 189, hoeheCm: 166, zggKg: 2475, leerKg: null, staerke: [1, 1, 1], sitze: 3,
    tragen: 0, motorArt: "diesel", tueren: 5, leistungKw: 140, reifenJeAchse: null, fuehrerschein: "B", besonderheiten: [],
  });
  // Eine HU, die vor gut zwei Jahren war: überfällig.
  const heute = tagInZone(Date.now());
  const vor25Monaten = new Date(Date.now() - 760 * 86_400_000);
  speicherePruefung(t.db, kdow, null, { art: "HU", name: "HU (TÜV)", monate: 24, kmAbstand: null, zuletzt: tagInZone(vor25Monaten.getTime()), vonHand: null }, heute);
  setzeAktiv(t.db, rtw, false);
});

describe("Fahrzeuge im MCP-Server", () => {
  it("ohne Zugang keine Werkzeuge", async () => {
    expect((await verbinde(person(["wartung-nutzer"]))).namen).toEqual([]);
  });

  it("mit Zugang nur lesende Werkzeuge", async () => {
    const { namen } = await verbinde(person(["fahrzeuge-nutzer"]));
    expect(namen.sort()).toEqual(["fahrzeuge_akte", "fahrzeuge_faellig", "fahrzeuge_liste"]);
  });

  it("fahrzeuge_liste filtert nach Status und Suche", async () => {
    const { rufe } = await verbinde(person(["fahrzeuge-nutzer"]));
    const imDienst = json<{ id: string; leistungPs: number; zustand: string }[]>(await rufe("fahrzeuge_liste"));
    expect(imDienst.map((f) => f.id)).toEqual([kdow]);
    expect(imDienst[0]).toMatchObject({ leistungPs: 190, zustand: "überfällig" });
    expect(json<{ id: string }[]>(await rufe("fahrzeuge_liste", { status: "ausser_dienst" })).map((f) => f.id)).toEqual([rtw]);
    expect(json<{ id: string }[]>(await rufe("fahrzeuge_liste", { status: "alle", suche: "ue-rk 140" })).map((f) => f.id)).toEqual([rtw]);
  });

  it("fahrzeuge_akte liefert Technik und Prüfungen, ein unbekanntes Fahrzeug ist ein Fehler", async () => {
    const { rufe } = await verbinde(person(["fahrzeuge-nutzer"]));
    const akte = json<{ technik: { modell: string }; pruefungen: { art: string; zustand: string }[] }>(await rufe("fahrzeuge_akte", { fahrzeug_id: kdow }));
    expect(akte.technik.modell).toBe("Audi Q5");
    expect(akte.pruefungen).toEqual([expect.objectContaining({ art: "HU", zustand: "überfällig" })]);
    expect((await rufe("fahrzeuge_akte", { fahrzeug_id: "gibt-es-nicht" })).isError).toBe(true);
  });

  it("fahrzeuge_faellig nennt die überfällige HU mit Kennung", async () => {
    const { rufe } = await verbinde(person(["fahrzeuge-admin"]));
    expect(json(await rufe("fahrzeuge_faellig"))).toEqual([expect.objectContaining({ fahrzeugId: kdow, art: "HU", dringlichkeit: "ueberfaellig" })]);
  });

  it("gibt keine Daten der angemeldeten Person heraus", async () => {
    const { rufe } = await verbinde(person(["fahrzeuge-nutzer"]));
    const alles = [
      await rufe("fahrzeuge_liste", { status: "alle" }), await rufe("fahrzeuge_akte", { fahrzeug_id: kdow }), await rufe("fahrzeuge_faellig"),
    ].map((r) => JSON.stringify(r)).join("\n");
    expect(alles).not.toMatch(/Helfer A|helfer@example\.org|sub-1/);
  });
});
