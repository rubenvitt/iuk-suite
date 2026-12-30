// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { DAUER_MS, RueckgaengigRahmen, useRueckgaengig, type Rueckgaengig } from "./Rueckgaengig";

let api: Rueckgaengig;
function Holer() {
  const r = useRueckgaengig();
  return <button type="button" data-rolle="holer" onClick={() => { api = r; }} />;
}
const meldungen = () => queryAll('[data-rolle="rueckgaengig"]');
const texte = () => meldungen().map((m) => m.querySelector("span")!.textContent);
const vergeht = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
const zeiger = (el: Element, typ: string, pointerType: string) => act(async () => {
  el.dispatchEvent(Object.assign(new MouseEvent(typ, { bubbles: true }), { pointerType }));
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await mount(<RueckgaengigRahmen><Holer /></RueckgaengigRahmen>);
  await clickElement(queryAll('[data-rolle="holer"]')[0]);
});
afterEach(async () => { await unmount(); vi.useRealTimers(); });

describe("RueckgaengigRahmen", () => {
  it("steht acht Sekunden da und geht dann von selbst", async () => {
    await act(async () => api.melde("Weg.", () => {}));
    await vergeht(DAUER_MS - 1);
    expect(texte()).toEqual(["Weg."]);
    await vergeht(1);
    expect(texte()).toEqual([]);
  });

  it("„Rückgängig“ läuft einmal und nimmt die Meldung weg; ohne Rückweg gibt es keinen Knopf", async () => {
    const zurueck = vi.fn();
    await act(async () => api.melde("Weg.", zurueck));
    const knopf = meldungen()[0].querySelector("button")!;
    await clickElement(knopf);
    await clickElement(knopf);
    expect(zurueck).toHaveBeenCalledTimes(1);
    expect(texte()).toEqual([]);
    await act(async () => api.melde("Wieder da."));
    expect(meldungen()[0].querySelector("button")).toBeNull();
  });

  it("ohne Schlüssel ersetzt die neue die alte, und ihre Zeit beginnt von vorn", async () => {
    await act(async () => api.melde("Eins", () => {}));
    await vergeht(DAUER_MS - 1000);
    await act(async () => api.melde("Zwei", () => {}));
    await vergeht(DAUER_MS - 1000);
    expect(texte()).toEqual(["Zwei"]);
  });

  it("verschiedene Schlüssel stehen nebeneinander, höchstens drei; `schliesse` nimmt genau eine weg", async () => {
    await act(async () => { for (const k of ["a", "b", "c", "d"]) api.melde(k, () => {}, { schluessel: k }); });
    expect(texte()).toEqual(["b", "c", "d"]);
    await act(async () => api.schliesse("c"));
    expect(texte()).toEqual(["b", "d"]);
  });

  it("unter dem Mauszeiger läuft die Zeit nicht ab, nach einem Tipp schon", async () => {
    await act(async () => api.melde("Weg.", () => {}));
    await zeiger(meldungen()[0], "pointerover", "mouse");
    await vergeht(DAUER_MS * 2);
    expect(texte()).toEqual(["Weg."]);
    await zeiger(meldungen()[0], "pointerout", "mouse");
    await vergeht(DAUER_MS);
    expect(texte()).toEqual([]);
    await act(async () => api.melde("Weg.", () => {}));
    await zeiger(meldungen()[0], "pointerover", "touch");
    await vergeht(DAUER_MS);
    expect(texte()).toEqual([]);
  });

  it("`fokus` setzt den Fokus auf „Rückgängig“, sonst bleibt er, wo er ist", async () => {
    await act(async () => api.melde("Eins", () => {}));
    expect(meldungen()[0].contains(document.activeElement)).toBe(false);
    await act(async () => api.melde("Zwei", () => {}, { fokus: true }));
    expect(document.activeElement).toBe(meldungen()[0].querySelector("button"));
  });
});

describe("eine Meldung für alle Module", () => {
  const dateien = (ordner: string): string[] => readdirSync(ordner, { withFileTypes: true, recursive: true })
    .filter((d) => d.isFile() && d.name.endsWith(".tsx") && !d.name.endsWith(".test.tsx")).map((d) => join(d.parentPath, d.name));
  const EIGENBAU = /\b(?:message|notification)\s*\.\s*\w+\(\s*\{[\s\S]{0,1200}?Rückgängig\s*<\/Button>/;

  it("kein Modul baut „Rückgängig“ in eine antd-Meldung", () => {
    expect('message.open({ key, content: <Button>Rückgängig</Button> })').toMatch(EIGENBAU);
    expect(dateien("src/app").filter((f) => EIGENBAU.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("das Wurzel-Layout trägt den Rahmen", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("<RueckgaengigRahmen>{children}</RueckgaengigRahmen>");
  });
});
