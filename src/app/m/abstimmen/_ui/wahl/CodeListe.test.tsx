// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const ungueltig = vi.hoisted(() => vi.fn());
vi.mock("../../_actions/wahl", () => ({
  codeUngueltig: (...a: unknown[]) => ungueltig(...a),
  codesNachlegen: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { CodeListe } from "./CodeListe";

const CODES = [
  { nummer: 1, code: "K7QM-3XRP-9TDF", verbraucht: false, ungueltig: false },
  { nummer: 2, code: null, verbraucht: true, ungueltig: false },
  { nummer: 3, code: null, verbraucht: false, ungueltig: true },
];

const schreiben = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  localStorage.clear();
  schreiben.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: schreiben }, configurable: true });
});
afterEach(async () => { await unmount(); });

describe("CodeListe", () => {
  it("„Kopieren“ schreibt den vollen Link in die Zwischenablage", async () => {
    await mount(<App><CodeListe wahlId="w1" basis="https://abstimmen.example" codes={CODES} offen /></App>);
    await clickElement(query("[data-rolle='code-kopieren'][data-nummer='1']"));
    await act(async () => {});
    expect(schreiben).toHaveBeenCalledWith("https://abstimmen.example/w/K7QM-3XRP-9TDF");
  });

  it("Kopieren und „Ungültig machen“ nur bei freien Codes", async () => {
    await mount(<App><CodeListe wahlId="w1" basis="https://abstimmen.example" codes={CODES} offen /></App>);
    expect(queryAll("[data-rolle='code-kopieren']")).toHaveLength(1);
    expect(queryAll("[data-rolle='code-ungueltig']")).toHaveLength(1);
  });

  it("„ausgegeben“ steht nur im Browser", async () => {
    await mount(<App><CodeListe wahlId="w1" basis="https://abstimmen.example" codes={CODES} offen /></App>);
    await clickElement(query("[data-rolle='code-ausgegeben'][data-nummer='1'] input"));
    expect(JSON.parse(localStorage.getItem("abstimmen:ausgegeben:w1") ?? "[]")).toEqual([1]);
  });

  it("steht im Rahmen von `TabellenVollhoehe` — kein fester zweiter Scroller (Falle 16)", async () => {
    await mount(<App><CodeListe wahlId="w1" basis="https://abstimmen.example" codes={CODES} offen /></App>);
    const rahmen = query("[data-rolle='tabellenrahmen']");
    expect(rahmen.querySelector("[aria-label='Wahlcodes'], table")).not.toBeNull();
    expect(rahmen.textContent).toContain("1 Code ist frei");
  });
});
