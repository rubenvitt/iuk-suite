// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { artikel, buchungen, chargen, lagerorte } from "../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../_db/testdb";
import { HANDLAGER_ID } from "../../../_lib/konstanten";
import { ablaufListe, type AblaufZeile } from "../../../_lib/lesepfade/ablauf";
import { AblaufListe } from "./AblaufListe";

const mocks = vi.hoisted(() => ({ eine: vi.fn(), sammel: vi.fn(), zurueck: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../../../_actions/aussondern", () => ({
  aussondern: (...a: unknown[]) => mocks.eine(...a),
  aussondernSammel: (...a: unknown[]) => mocks.sammel(...a),
  aussondernZuruecknehmen: (...a: unknown[]) => mocks.zurueck(...a),
}));

const ZEILE: AblaufZeile = {
  id: "z-1", artikelId: "a-1", name: "Kompressen", ort: "Schrank 1", zusatz: "LOT-1", hinweis: null, menge: "4 Stk",
  verfall: "2026-07", datum: "07/26", abgelaufen: true, href: null, raus: { chargeId: "c-1", lagerortId: "s-1" },
};
const ZEILEN: AblaufZeile[] = [
  ZEILE,
  { ...ZEILE, id: "z-2", ort: "Schrank 2", raus: { chargeId: "c-1", lagerortId: "s-2" } },
  { ...ZEILE, id: "z-3", ort: "RTW 1", name: "Pflaster", raus: null, href: "/verwaltung/fahrzeuge/rtw-1" },
  { ...ZEILE, id: "z-4", name: "Binde", abgelaufen: false, raus: null },
];

const knopf = (text: string) => queryAll("button").find((b) => b.textContent === text || b.getAttribute("aria-label") === text);
const tippe = async (text: string) => {
  await clickElement(knopf(text)!);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.eine.mockResolvedValue({ ok: true, wert: { buchungIds: ["b-1"] } });
  mocks.sammel.mockResolvedValue({ ok: true, wert: { buchungIds: ["b-1", "b-2"], uebersprungen: [] } });
  mocks.zurueck.mockResolvedValue({ ok: true });
});
afterEach(unmount);

describe("AblaufListe", () => {
  it("trennt Abgelaufenes von dem, was bald abläuft, und bietet Aussondern nur im Lager an", async () => {
    await mount(<AblaufListe zeilen={ZEILEN} lagerId={HANDLAGER_ID} />);
    expect(queryAll("section").map((s) => [s.getAttribute("aria-label"), s.querySelectorAll("[data-zeile]").length]))
      .toEqual([["Abgelaufen", 3], ["Läuft bald ab", 1]]);
    expect(queryAll("[data-zeile] button").map((b) => b.getAttribute("aria-label")))
      .toEqual(["Kompressen, Schrank 1, LOT-1 aussondern", "Kompressen, Schrank 2, LOT-1 aussondern"]);
    expect(queryAll("[data-zeile] a").map((a) => a.getAttribute("href"))).toContain("/verwaltung/fahrzeuge/rtw-1");
  });

  it("sondert genau die genannte Charge am genannten Ort aus und nimmt es zurück", async () => {
    await mount(<AblaufListe zeilen={ZEILEN} lagerId={HANDLAGER_ID} />);
    await tippe("Kompressen, Schrank 2, LOT-1 aussondern");
    expect(mocks.eine).toHaveBeenCalledWith({
      chargeId: "c-1", lagerortId: "s-2", lagerId: HANDLAGER_ID, kommentar: "Verfallskontrolle, LOT-1",
    });
    expect(query("[data-rolle='tat-meldung']").textContent).toContain("4 Stk Kompressen ausgesondert");
    await tippe("Rückgängig");
    expect(mocks.zurueck).toHaveBeenCalledWith({ buchungIds: ["b-1"] });
  });

  it("sondert alles auf einmal aus, je Charge mit ihren Orten, und nur was die Suche zeigt", async () => {
    await mount(<AblaufListe zeilen={ZEILEN} lagerId={HANDLAGER_ID} />);
    await tippe("Alle 2 im Lager aussondern");
    expect(mocks.sammel).toHaveBeenCalledWith({ lagerId: HANDLAGER_ID, chargen: [{ chargeId: "c-1", lagerortIds: ["s-1", "s-2"] }] });

    await fill("input[type='search']", "schrank 2");
    expect(queryAll("[data-zeile]").map((z) => z.getAttribute("data-zeile"))).toEqual(["z-2"]);
    expect(knopf("Alle 2 im Lager aussondern")).toBeUndefined();
  });

  it("zeigt den Satz der Action, wenn es nicht klappt", async () => {
    mocks.eine.mockResolvedValue({ ok: false, fehler: "Die Charge ist nicht mehr da." });
    await mount(<AblaufListe zeilen={ZEILEN} lagerId={HANDLAGER_ID} />);
    await tippe("Kompressen, Schrank 1, LOT-1 aussondern");
    expect(query("[role='alert']").textContent).toContain("Die Charge ist nicht mehr da.");
    expect(knopf("Rückgängig")).toBeUndefined();
  });

  it("unterscheidet leer von nicht gefunden", async () => {
    await mount(<AblaufListe zeilen={[]} lagerId={HANDLAGER_ID} />);
    expect(document.body.textContent).toContain("Nichts läuft ab");
    await unmount();
    await mount(<AblaufListe zeilen={ZEILEN} lagerId={HANDLAGER_ID} />);
    await fill("input[type='search']", "xyz");
    expect(document.body.textContent).toContain("Kein Treffer");
  });
});

describe("ablaufListe", () => {
  let t: TestDb;
  beforeEach(() => { t = migrierteTestDb("lagerbuch-ablauf-"); });
  afterEach(() => t.schliessen());

  it("nennt Lager und Einheit einzeln und gibt nur Abgelaufenes aus dem Lager zum Aussondern frei", () => {
    const ts = new Date("2026-08-01T10:00:00Z");
    t.db.insert(lagerorte).values({ id: "rtw-1", name: "RTW 1", typ: "fahrzeug", einheitenart: "fahrzeug" }).run();
    t.db.insert(artikel).values({ id: "a", name: "Kompressen", einheit: "Stk", fach: "A1", mindestbestand: 0, aktiv: true, createdAt: ts }).run();
    t.db.insert(chargen).values([
      { id: "c-weg", artikelId: "a", chargenNr: "LOT-1", verfall: "2026-07", createdAt: ts },
      { id: "c-bald", artikelId: "a", chargenNr: "LOT-2", verfall: "2026-08", createdAt: ts },
      { id: "c-gut", artikelId: "a", chargenNr: "LOT-3", verfall: "2099-12", createdAt: ts },
    ]).run();
    t.db.insert(buchungen).values([["c-weg", HANDLAGER_ID, 3], ["c-weg", "rtw-1", 2], ["c-bald", HANDLAGER_ID, 1], ["c-gut", HANDLAGER_ID, 9]].map(([chargeId, ort, menge], i) => ({
      id: `b-${i}`, ts, typ: "zugang" as const, artikelId: "a", chargeId: chargeId as string, lagerortId: ort as string, menge: menge as number,
      quelleTyp: "system" as const, quelleId: "test",
    }))).run();

    expect(ablaufListe(t.db, HANDLAGER_ID, new Date("2026-08-07T12:00:00Z"))
      .map((z) => [z.zusatz, z.ort, z.menge, z.abgelaufen, z.raus, z.href])).toEqual([
      ["LOT-1", "Handlager ohne Schrank", "3 Stk", true, { chargeId: "c-weg", lagerortId: HANDLAGER_ID }, null],
      ["LOT-1", "RTW 1", "2 Stk", true, null, "/verwaltung/fahrzeuge/rtw-1"],
      ["LOT-2", "Handlager ohne Schrank", "1 Stk", false, null, null],
    ]);
  });
});
