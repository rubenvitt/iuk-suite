// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { artikel, fahrzeugTemplates, lagerorte, sollPositionen, templatePositionen } from "../../../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../../../_db/testdb";
import VorlageDetailSeite, { dynamic } from "./page";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), fachpflege: vi.fn() }));

// Der Riegel der Seite ist hier nicht Gegenstand: `lagerbuch/riegel.test.ts`, `e2e/verwaltungsriegel.spec.ts`.
vi.mock("../../../../_lib/zugang", () => ({ requireLagerbuchAdmin: vi.fn() }));
vi.mock("../../../../_db/client", () => ({ getDb: () => mocks.getDb() }));
vi.mock("../../../../_actions/faecher", () => ({
  fachpflege: (...a: unknown[]) => mocks.fachpflege(...a), fachpflegeRueckgaengig: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const NOW = new Date("2026-08-07T12:00:00Z");
const echt = window.getComputedStyle.bind(window);
let t: TestDb;
const seite = async (id = "v") => VorlageDetailSeite({ params: Promise.resolve({ id }) });
const knopf = (text: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.textContent === text).at(-1);
const warte = () => act(async () => { await new Promise((fertig) => setTimeout(fertig, 0)); });
const verbunden = () => query("[data-rolle='verbunden']");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e));
  mocks.fachpflege.mockResolvedValue({ ok: true, wert: { zurueck: "k", fuerAlle: [], fach: null } });
  t = migrierteTestDb("lagerbuch-vorlage-seite-");
  mocks.getDb.mockReturnValue(t.db);
  t.db.insert(fahrzeugTemplates).values({ id: "v", name: "RTW Standard", aktiv: true, createdAt: NOW }).run();
  t.db.insert(artikel).values({ id: "a", name: "Mullbinde", einheit: "Stk", fach: "A1", mindestbestand: 0, aktiv: true, createdAt: NOW }).run();
  t.db.insert(templatePositionen).values({ id: "tp", templateId: "v", fachLabel: "Fach 2", sort: 1, artikelId: "a", soll: 4 }).run();
  t.db.insert(lagerorte).values([
    { id: "r1", name: "RTW 1", typ: "fahrzeug" as const, aktiv: true, templateId: "v" },
    { id: "r2", name: "RTW 2", typ: "fahrzeug" as const, aktiv: true, templateId: "v" },
    { id: "r3", name: "RTW 3", typ: "fahrzeug" as const, aktiv: true, templateId: null },
  ]).run();
  t.db.insert(sollPositionen).values([
    { id: "s1", fahrzeugId: "r1", fachLabel: "Fach 2", sort: 1, artikelId: "a", soll: 4, templatePositionId: "tp" },
    { id: "s2", fahrzeugId: "r2", fachLabel: "Fach 2", sort: 1, artikelId: "a", soll: 2, templatePositionId: "tp" },
  ]).run();
});
afterEach(async () => { await unmount(); t.schliessen(); vi.restoreAllMocks(); });

describe("Vorlage", () => {
  it("ist dynamisch und für unbekannte Kennungen ein 404", async () => {
    expect(dynamic).toBe("force-dynamic");
    await expect(seite("fehlt")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("zeigt Fächer mit Soll, ohne Bestand, und darunter, wer anders ist", async () => {
    await mount(<>{await seite()}</>);
    expect(query("h1").textContent).toBe("RTW Standard");
    expect(query("[data-rolle='fachblatt']").textContent).toContain("Mullbinde");
    expect(query("[data-rolle='fachblatt'] input[aria-label*='Soll']")).toBeTruthy();
    expect(queryAll("[data-rolle='verbunden'] a").map((a) => a.getAttribute("href")))
      .toEqual(["/verwaltung/fahrzeuge/r1", "/verwaltung/fahrzeuge/r2"]);
    expect(verbunden().textContent).toContain("wie die Vorlage");
    expect(verbunden().textContent).toContain("Mullbinde: 2 statt 4");
  });

  it("gleicht eine Einheit an oder überträgt auf alle", async () => {
    await mount(<>{await seite()}</>);
    await clickElement(knopf("Angleichen")!);
    expect(mocks.fachpflege).toHaveBeenCalledWith({ ziel: { art: "einheit", id: "r2" }, tat: { art: "angleichen" } });
    await clickElement(knopf("Auf alle übertragen")!);
    await warte();
    expect(mocks.fachpflege).toHaveBeenLastCalledWith({ ziel: { art: "vorlage", id: "v" }, tat: { art: "uebertragen" } });
  });

  it("bietet „Auf alle übertragen“ nicht an, wenn nur Gewolltes abweicht", async () => {
    t.db.update(sollPositionen).set({ ueberschrieben: true }).run();
    await mount(<>{await seite()}</>);
    expect(knopf("Auf alle übertragen")).toBeUndefined();
    expect(knopf("Angleichen")).toBeDefined();
  });

  it("nimmt Einheiten dazu", async () => {
    await mount(<>{await seite()}</>);
    await clickElement(knopf("Dazunehmen")!);
    await warte();
    const wahl = Array.from(document.body.querySelectorAll<HTMLElement>("[role='dialog'] [role='checkbox']"));
    expect(wahl.map((w) => w.textContent)).toEqual(["RTW 3"]);
    await clickElement(wahl[0]!);
    await clickElement(knopf("Dazunehmen")!);
    await warte();
    expect(mocks.fachpflege).toHaveBeenCalledWith({ ziel: { art: "vorlage", id: "v" }, tat: { art: "verbinden", einheiten: ["r3"] } });
  });
});
