// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import type { FachBlattDaten } from "../../_lib/lesepfade/fachblatt";
import { FachBlatt } from "./FachBlatt";

/**
 * IDA-538 — das Blatt bedient sich ohne Speichern-Knopf: jede Geste ist genau EINE Tat. Was sie in der
 * Datenbank bewirkt, prüft `_actions/faecher.test.ts`.
 */
const mocks = vi.hoisted(() => ({ fachpflege: vi.fn(), rueckgaengig: vi.fn() }));
vi.mock("../../_actions/faecher", () => ({
  fachpflege: (...a: unknown[]) => mocks.fachpflege(...a), fachpflegeRueckgaengig: (...a: unknown[]) => mocks.rueckgaengig(...a),
}));
vi.mock("../../_actions/plomben", () => ({ plombeAnlegen: vi.fn(), plombeAendern: vi.fn(), plombeLoeschen: vi.fn(), pruefePlombeLoeschbar: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const kasten = (x: number) => ({ x, y: 0, breite: 4, hoehe: 4 });
const DATEN: FachBlattDaten = {
  ziel: { art: "einheit", id: "r1" }, name: "RTW 1", vorlage: { id: "v", name: "RTW" }, vorlageGeteilt: true, auchAuf: ["RTW 2"], umriss: "lang", istTasche: false,
  faecher: [
    { name: "Schrank", tasche: null, umriss: null, kasten: kasten(0), hinweis: "1 fehlt", anzahl: 2 },
    { name: "Rucksack", tasche: null, umriss: null, kasten: kasten(5), hinweis: null, anzahl: 0 },
  ],
  positionen: [
    { id: "p1", fach: "Schrank", artikelId: "a1", name: "Mullbinde", einheit: "Stk.", soll: 4, sollMax: null, immerZaehlen: false, da: 2, sollGesamt: 4, faecher: 1, verfall: null, vorlage: "6" },
  ],
  gestrichen: [{ templatePositionId: "tp2", fach: "Schrank", name: "Pflaster", soll: "2" }],
  sortierbar: [],
  dinge: [
    { art: "bz", id: "bz1", name: "BZ-Gerät", fach: null, nr: "7", hinweis: null, href: "/verwaltung/bz/bz1" },
    { art: "geraet", id: "g1", name: "Blutdruckmanschette", fach: null, nr: null, hinweis: null, href: "/verwaltung/geraete/g1" },
  ],
  plomben: [],
  vorrat: { artikel: [{ id: "a1", name: "Mullbinde" }, { id: "a2", name: "Schere" }], dinge: [] },
  wartung: [],
};
const OHNE_LOSES = { ...DATEN, dinge: [] };
const warte = (ms = 0) => act(async () => { await new Promise((fertig) => setTimeout(fertig, ms)); });
const knopf = (text: string | RegExp, in_: ParentNode = document.body) => {
  const t = Array.from(in_.querySelectorAll<HTMLElement>("button")).find((b) => (typeof text === "string" ? b.textContent === text || b.getAttribute("aria-label") === text : text.test(b.textContent ?? "")));
  if (!t) throw new Error(`Kein Knopf: ${text}`);
  return t;
};
const taten = () => mocks.fachpflege.mock.calls.map(([e]) => (e as { tat: unknown }).tat);
const echt = window.getComputedStyle.bind(window);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e));
  mocks.fachpflege.mockResolvedValue({ ok: true, wert: { zurueck: "k1", fuerAlle: [], fach: null } });
  mocks.rueckgaengig.mockResolvedValue({ ok: true, wert: null });
  window.history.replaceState(null, "", "/");
});
afterEach(async () => { await unmount(); vi.restoreAllMocks(); });

describe("Ohne Fach", () => {
  it("steht zuerst da; markieren und Fach antippen legt alles auf einmal hinein", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    const ohne = query("[data-rolle='ohne-fach']");
    expect(ohne.textContent).toContain("BZ-Gerät");
    await clickElement(knopf("Alle", ohne));
    await clickElement(knopf(/Rucksack/, ohne));
    await warte();
    expect(taten()).toEqual([{ art: "legen", fach: "Rucksack", dinge: [{ art: "bz", id: "bz1" }, { art: "geraet", id: "g1" }] }]);
    expect(query("[data-rolle='fach-meldung']").textContent).toContain("2 Teile in Rucksack");
  });

  it("geht auch über den Grundriss", async () => {
    await mount(<FachBlatt daten={DATEN} />);
    await clickElement(query("[data-rolle='skizze'] [aria-label^='2, Rucksack']"));
    await warte();
    expect(taten()).toEqual([{ art: "legen", fach: "Rucksack", dinge: [{ art: "bz", id: "bz1" }] }]);
  });
});

describe("Ein Fach", () => {
  it("sammelt schnelles Zählen zu einer Änderung und bietet „Für alle“ und „Rückgängig“ an", async () => {
    mocks.fachpflege.mockResolvedValueOnce({ ok: true, wert: { zurueck: "k1", fuerAlle: ["p1"], fach: null } });
    await mount(<FachBlatt daten={OHNE_LOSES} />);
    for (let i = 0; i < 3; i += 1) await clickElement(knopf("Soll Mullbinde mehr"));
    expect(taten()).toEqual([]);
    await warte(700);
    expect(taten()).toEqual([{ art: "soll", id: "p1", soll: 7 }]);

    await clickElement(knopf("Für alle RTW"));
    await warte();
    // `nach` hängt die zweite Änderung an die erste: einmal Rückgängig nimmt beide zurück.
    expect(mocks.fachpflege).toHaveBeenLastCalledWith({ ziel: DATEN.ziel, tat: { art: "fuer-alle", ids: ["p1"] }, nach: "k1" });
    await clickElement(knopf("Rückgängig"));
    await warte();
    expect(mocks.rueckgaengig).toHaveBeenCalledWith("k1");
    expect(query("[role='status']").textContent).toContain("Rückgängig gemacht");
  });

  it("nennt den Bestand über mehrere Fächer als Gesamtzahl, nicht neben dem Soll dieses Fachs (IDA-548)", async () => {
    await mount(<FachBlatt daten={{ ...OHNE_LOSES, positionen: [{ ...DATEN.positionen[0]!, soll: 2, da: 8, sollGesamt: 8, faecher: 4 }] }} />);
    const zeile = query("[data-rolle='position']");
    expect(zeile.textContent).toContain("Insgesamt 8 von 8 da, verteilt auf 4 Fächer");
    expect(zeile.textContent!.match(/8/g)).toHaveLength(2);
  });

  it("zeigt, was fehlt, was die Vorlage will und was hier gestrichen ist", async () => {
    await mount(<FachBlatt daten={OHNE_LOSES} />);
    const inhalt = query("[data-rolle='fach-inhalt']");
    expect(inhalt.textContent).toContain("RTW: 6");
    expect(inhalt.textContent).toContain("hier gestrichen, RTW: 2");
    await clickElement(knopf("Zurückholen", inhalt));
    await warte();
    expect(taten()).toEqual([{ art: "angleichen", templatePositionId: "tp2" }]);
  });

  it("nimmt Material über das eine Feld auf, auch ganz neues", async () => {
    await mount(<FachBlatt daten={OHNE_LOSES} />);
    const feld = "input[aria-label='Material oder Gerät hinzufügen']";
    await fill(feld, "sche");
    await clickElement(knopf("Schere"));
    await warte();
    await fill(feld, "Wärmedecke");
    await clickElement(knopf("„Wärmedecke“ neu anlegen"));
    await warte();
    expect(taten()).toEqual([{ art: "dazu", fach: "Schrank", artikelId: "a2" }, { art: "dazu-neu", fach: "Schrank", name: "Wärmedecke" }]);
  });

  it("sagt bei einer Ablehnung den Satz des Servers und bietet kein Rückgängig", async () => {
    mocks.fachpflege.mockResolvedValueOnce({ ok: false, fehler: "Das Fach gibt es schon." });
    await mount(<FachBlatt daten={OHNE_LOSES} />);
    await clickElement(knopf("Fach"));
    await warte();
    expect(query("[role='alert']").textContent).toContain("Das Fach gibt es schon.");
    expect(queryAll("[role='alert'] button")).toHaveLength(1);
  });
});

describe("Anordnen", () => {
  it("nennt, wer dieselben Fächer hat, und löst die Einheit auf Wunsch davon", async () => {
    await mount(<FachBlatt daten={OHNE_LOSES} />);
    await clickElement(knopf("Anordnen"));
    expect(query("[data-rolle='gilt-auch']").textContent).toContain("Gilt auch für RTW 2");
    await clickElement(knopf("Nur RTW 1 ändern"));
    await clickElement(knopf("Rucksack früher"));
    await warte();
    expect(taten()).toEqual([{ art: "nur-hier" }, { art: "fach-folge", faecher: ["Rucksack", "Schrank"] }]);
  });
});

describe("An einer Vorlage", () => {
  const VORLAGE: FachBlattDaten = {
    ...OHNE_LOSES, ziel: { art: "vorlage", id: "v" }, name: "RTW", gestrichen: [],
    positionen: [{ ...DATEN.positionen[0]!, da: null, vorlage: null }],
  };
  it("fehlt der Bestand, und eine Änderung lässt sich auf alle übertragen", async () => {
    await mount(<FachBlatt daten={VORLAGE} />);
    expect(query("[data-rolle='fach-inhalt']").textContent).not.toContain("da");
    await clickElement(knopf("Soll Mullbinde weniger"));
    await warte(700);
    await clickElement(knopf("Auf alle übertragen"));
    await warte();
    expect(taten()).toEqual([{ art: "soll", id: "p1", soll: 3 }, { art: "uebertragen" }]);
  });
});

describe("Liste", () => {
  it("öffnet sich über die Adresse, auch mit dem alten Namen „bestand“", async () => {
    window.history.replaceState(null, "", "/?reiter=bestand");
    await mount(<FachBlatt daten={DATEN} liste={<p>Alles</p>} />);
    expect(document.body.textContent).toContain("Alles");
    await clickElement(knopf("Fächer"));
    expect(query("[data-rolle='ohne-fach']")).toBeTruthy();
    expect(window.location.search).toBe("");
  });
});
