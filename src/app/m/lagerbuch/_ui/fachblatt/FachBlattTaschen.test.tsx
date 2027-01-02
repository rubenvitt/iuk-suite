// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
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
    expect(queryAll("[data-rolle='skizze'] g[role='button']").map((g) => g.getAttribute("aria-label")).sort()).toEqual(["1, Schrank", "2, Heck", R]);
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

describe("Fächer verschieben (IDA-542)", () => {
  const blatt = () => query("[data-rolle='faecher-verschieben']");
  const markiere = (name: string) => clickElement(queryAll("[data-rolle='faecher-verschieben'] [role='checkbox']").find((b) => b.querySelector("strong")?.textContent === name)!);

  it("macht aus markierten Fächern eine Tasche und öffnet sie", async () => {
    mocks.fachpflege.mockResolvedValue({ ok: true, wert: { zurueck: "k1", fuerAlle: [], fach: "Koffer" } });
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(knopf("Fächer verschieben"));
    await markiere("Schrank");
    await clickElement(query("[data-rolle='skizze'] [aria-label='2, Heck']"));
    await clickElement(knopf("Neue Tasche", blatt()));
    await fill("[data-rolle='faecher-verschieben'] input", "Koffer");
    expect(knopf("Koffer", blatt()).getAttribute("aria-pressed")).toBe("true");
    await clickElement(knopf("Tasche anlegen", blatt()));
    await warte();
    expect(taten()).toEqual([{ art: "tasche-aus", faecher: ["Schrank", "Heck"], name: "Koffer", umriss: "koffer" }]);
    expect(new URLSearchParams(window.location.search).get("fach")).toBe("Koffer");
  });

  it("nimmt ein Fach aus der Tasche und bietet nur Orte an, an denen es nicht schon liegt", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(knopf("Fächer verschieben"));
    await markiere("Deckelfach");
    expect(queryAll("[data-rolle='faecher-verschieben'] h3 + div button").map((b) => b.textContent)).toEqual(["RTW 1", "Neue Tasche"]);
    await clickElement(knopf("RTW 1", blatt()));
    await warte();
    expect(taten()).toEqual([{ art: "fach-umhaengen", faecher: [`${R} – Deckelfach`], tasche: null }]);
    expect(exists("[data-rolle='faecher-verschieben']")).toBe(false);
  });

  it("fehlt an einer Tasche, die selbst die Einheit ist", async () => {
    await mount(<FachBlatt daten={{ ...DATEN, istTasche: true, positionen: [], faecher: DATEN.faecher.filter((f) => f.tasche === null) }} />);
    expect(() => knopf("Fächer verschieben")).toThrow();
  });
});

describe("Eigener Umriss (IDA-545)", () => {
  const teile = () => queryAll("[data-rolle='skizze'] g[role='button']");
  const pfeil = (e: Element, key: string) => act(async () => { e.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });

  it("speichert erst mit Übernehmen, mit allen Zügen in einem Wert", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(knopf("Anordnen"));
    await clickElement(knopf("Eigener Umriss"));
    expect(teile()).toHaveLength(2);
    await pfeil(teile().find((g) => g.getAttribute("aria-label") === "1, Teil 1")!, "ArrowLeft");
    await pfeil(teile().find((g) => g.getAttribute("aria-label") === "2, Teil 2")!, "ArrowUp");
    expect(taten()).toEqual([]);
    await clickElement(knopf("Übernehmen"));
    await warte();
    expect(taten()).toEqual([{ art: "umriss", umriss: "eigen:2,2,19,10;23,3,6,6" }]);
    expect(queryAll("[data-rolle='umriss-zeichnen']")).toHaveLength(0);
  });

  it("zeichnet in der Tasche deren Umriss, und das letzte Teil bleibt", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(ort(R));
    await clickElement(knopf("Anordnen"));
    await clickElement(knopf("Eigener Umriss"));
    await clickElement(knopf("Teil 1 löschen"));
    await clickElement(knopf("Teil 1 löschen"));
    expect(teile()).toHaveLength(1);
    expect((knopf("Teil 1 löschen") as HTMLButtonElement).disabled).toBe(true);
    await clickElement(knopf("Übernehmen"));
    await warte();
    expect(taten()).toEqual([{ art: "tasche-umriss", fach: R, umriss: "eigen:23,6,4,5" }]);
  });
});
