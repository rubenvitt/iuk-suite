// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fillElement, mount, queryPortal, unmount, click } from "@/app/m/qr/_lib/test-dom";

const oeffnen = vi.hoisted(() => vi.fn());
vi.mock("../../_actions/wahl", () => ({ wahlOeffnen: (...a: unknown[]) => oeffnen(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { OeffnenDialog } from "./OeffnenDialog";

/** Bis der Schlüssel erzeugt ist (WebCrypto, asynchron) und der Dialog steht. */
async function warteAufDialog() {
  for (let i = 0; i < 50 && !document.querySelector("[data-rolle='auszaehlschluessel']"); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}

const bestaetigen = () => queryPortal<HTMLButtonElement>("[data-rolle='wahl-oeffnen-bestaetigen']");

beforeEach(() => { oeffnen.mockReset(); });
afterEach(async () => { await unmount(); });

describe("OeffnenDialog", () => {
  it("„Wahl öffnen“ bleibt aus, bis das Häkchen „gesichert“ gesetzt ist", async () => {
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    await fillElement(queryPortal<HTMLInputElement>("#oeffnen-anzahl"), "12");
    expect(bestaetigen().disabled).toBe(true);
    expect(queryPortal("[data-rolle='auszaehlschluessel']").textContent).toMatch(/^ABST1\./);
    await clickElement(queryPortal("[data-rolle='gesichert'] input"));
    expect(bestaetigen().disabled).toBe(false);
  });

  it("schickt nur den öffentlichen Schlüssel und die Zahl — nie den Auszählschlüssel", async () => {
    oeffnen.mockResolvedValue({ ok: true, daten: null });
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    await fillElement(queryPortal<HTMLInputElement>("#oeffnen-anzahl"), "12");
    await clickElement(queryPortal("[data-rolle='gesichert'] input"));
    await clickElement(bestaetigen());
    await act(async () => {});
    expect(oeffnen).toHaveBeenCalledTimes(1);
    const argumente = oeffnen.mock.calls[0];
    expect(argumente[0]).toBe("w1");
    expect(argumente[2]).toBe(12);
    expect(typeof argumente[1]).toBe("string");
    expect(argumente.some((a) => typeof a === "string" && a.startsWith("ABST1."))).toBe(false);
    expect(JSON.stringify(argumente)).not.toContain("ABST1.");
  });
});
