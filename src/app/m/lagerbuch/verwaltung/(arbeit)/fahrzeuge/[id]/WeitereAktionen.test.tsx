// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, unmount } from "@/app/m/qr/_lib/test-dom";
import { WeitereAktionen } from "./WeitereAktionen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../../../../_actions/o2", () => ({ createFlasche: vi.fn() }));

const eintraege = () => Array.from(document.body.querySelectorAll<HTMLElement>("[role='menuitem']"));

async function oeffnen(): Promise<void> {
  await mount(<WeitereAktionen fahrzeugId="rtw 1" lagerorte={[{ id: "rtw 1", name: "RTW 1", typ: "fahrzeug", kennung: null, einheitenart: "fahrzeug" }]} />);
  await clickElement(query("button[aria-label='Weitere Aktionen']"));
  await act(async () => { await Promise.resolve(); });
}

afterEach(async () => {
  await unmount();
});

describe("WeitereAktionen", () => {
  /** IDA-239 — das Journal kommt gefiltert auf genau diese Einheit. */
  it("führt zu allem Selteneren dieser Einheit", async () => {
    await oeffnen();
    expect(eintraege().map((e) => [e.textContent, e.querySelector("a")?.getAttribute("href") ?? null])).toEqual([
      ["Einstellungen", "/verwaltung/fahrzeuge/rtw%201?reiter=einstellungen"],
      ["Neue Sauerstoffflasche", null],
      ["Zählzettel abtippen", "/verwaltung/zaehlung?einheit=rtw%201"],
      ["Checkliste drucken", expect.stringContaining("rtw")],
      ["Fachetiketten drucken", "/verwaltung/fachetiketten?fz=rtw%201"],
      ["Buchungen", "/verwaltung/journal?ort=rtw%201"],
    ]);
  });

  it("legt eine Flasche gleich an dieser Einheit an", async () => {
    await oeffnen();
    await clickElement(eintraege().find((e) => e.textContent === "Neue Sauerstoffflasche")!);
    await act(async () => { await new Promise((fertig) => setTimeout(fertig, 0)); });
    const dialog = document.body.querySelector("[role='dialog']");
    expect(dialog?.textContent).toContain("RTW 1");
  });
});
