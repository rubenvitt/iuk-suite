// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import type { BlattFach, FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import { FachBlatt } from "./FachBlatt";

/** IDA-540 — Taschen auf dem Fachblatt: jeder Ort hat seinen Umriss und seine Fächer. */
const mocks = vi.hoisted(() => ({ fachpflege: vi.fn() }));
vi.mock("../../_actions/faecher", () => ({ fachpflege: (...a: unknown[]) => mocks.fachpflege(...a), fachpflegeRueckgaengig: vi.fn() }));
vi.mock("../../_actions/plomben", () => ({ plombeAnlegen: vi.fn(), plombeAendern: vi.fn(), plombeLoeschen: vi.fn(), pruefePlombeLoeschbar: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const R = "Rucksack";
const fach = (name: string, x: number, mehr: Partial<BlattFach> = {}): BlattFach =>
  ({ name, tasche: null, umriss: null, kasten: { x, y: 0, breite: 4, hoehe: 4 }, hinweis: null, anzahl: 0, ...mehr });
const DATEN: FachBlattDaten = {
  ziel: { art: "einheit", id: "r1" }, name: "RTW 1", vorlage: null, vorlageGeteilt: false, auchAuf: [], umriss: "lang", istTasche: false,
  faecher: [
    fach("Schrank", 0), fach("Heck", 5),
    fach(`${R} – Deckelfach`, 0, { tasche: R }), fach(`${R} – Hauptfach`, 5, { tasche: R }),
    fach(R, 9, { tasche: R, umriss: "rucksack", anzahl: 1, ganz: { anzahl: 1, hinweis: null } }),
  ],
  positionen: [
    { id: "p1", fach: R, artikelId: "a1", name: "Mullbinde", einheit: "Stk.", soll: 4, sollMax: null, immerZaehlen: false, da: 4, sollGesamt: 4, faecher: 1, verfall: null, vorlage: null },
  ],
  gestrichen: [], sortierbar: [], dinge: [], plomben: [], vorrat: { artikel: [], dinge: [] }, wartung: [],
};
const warte = () => act(async () => { await new Promise((fertig) => setTimeout(fertig, 0)); });
const knopf = (text: string, in_: ParentNode = document.body) => {
  const t = Array.from(in_.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent === text || b.getAttribute("aria-label") === text);
  if (!t) throw new Error(`Kein Knopf: ${text}`);
  return t;
};
const taten = () => mocks.fachpflege.mock.calls.map(([e]) => (e as { tat: unknown }).tat);
const zeilen = () => queryAll("ol[aria-label='Fächer'] li > button:first-child > span:nth-child(2)").map((e) => e.textContent);
const ort = (name: string) => knopf(name, query("[data-rolle='orte']"));
const echt = window.getComputedStyle.bind(window);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e));
  mocks.fachpflege.mockResolvedValue({ ok: true, wert: { zurueck: "k1", fuerAlle: [], fach: null } });
  window.history.replaceState(null, "", "/");
});
afterEach(async () => { await unmount(); vi.restoreAllMocks(); });

describe("Taschen auf dem Fachblatt", () => {
  it("zeigt am Fahrzeug seine Fächer und die Tasche als einen Eintrag", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    expect(ort("RTW 1").getAttribute("aria-pressed")).toBe("true");
    expect(zeilen()).toEqual(["Schrank", "Heck", R, "Fach"]);
    expect(queryAll("[data-rolle='skizze'] g[role='button']").map((g) => g.getAttribute("aria-label")).sort()).toEqual(["1, Schrank", "2, Heck", `Rucksack, ${R}`]);
  });

  it("zeigt in der Tasche ihre Fächer mit kurzem Namen", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(ort(R));
    expect(zeilen()).toEqual(["Ohne Fach", "Deckelfach", "Hauptfach", "Fach"]);
    expect(query("[data-rolle='skizze']").getAttribute("aria-label")).toBe(R);
  });

  it("verteilt, was in der Tasche noch kein Fach hat", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(ort(R));
    await clickElement(knopf("Auf Fächer verteilen"));
    await clickElement(query("[data-rolle='fach-inhalt'] [aria-checked]"));
    const ziel = queryAll("[data-rolle='fach-inhalt'] button").find((b) => b.textContent?.includes("Hauptfach"))!;
    await clickElement(ziel);
    await warte();
    expect(taten()).toEqual([{ art: "legen", fach: `${R} – Hauptfach`, dinge: [{ art: "soll", id: "p1" }] }]);
    expect(query("[data-rolle='fach-meldung']").textContent).toContain("Mullbinde in Hauptfach");
  });

  it("legt ein neues Fach in die offene Tasche und schickt beim Ordnen alle Fächer mit", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(ort(R));
    await clickElement(knopf("Anordnen"));
    await clickElement(knopf("Hauptfach früher"));
    await warte();
    expect(taten()).toEqual([{ art: "fach-folge", faecher: ["Schrank", "Heck", `${R} – Hauptfach`, `${R} – Deckelfach`, R] }]);
    mocks.fachpflege.mockClear();
    await clickElement(knopf("Fach"));
    await warte();
    expect(taten()).toEqual([{ art: "fach-neu", tasche: R }]);
  });

  it("stellt die ganze Tasche vor das Fahrzeug", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(knopf("Anordnen"));
    await clickElement(knopf(`${R} früher`));
    await warte();
    expect(taten()).toEqual([{ art: "fach-folge", faecher: [`${R} – Deckelfach`, `${R} – Hauptfach`, R, "Schrank", "Heck"] }]);
  });

  it("zeigt ohne Tasche keine Orte", async () => {
    await mount(<FachBlatt daten={{ ...DATEN, positionen: [], faecher: DATEN.faecher.filter((f) => f.tasche === null) }} />);
    expect(exists("[data-rolle='orte']")).toBe(false);
  });
});
