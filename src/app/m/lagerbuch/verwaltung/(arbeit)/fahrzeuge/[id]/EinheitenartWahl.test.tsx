// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { EinheitenartWahl } from "./EinheitenartWahl";

const mocks = vi.hoisted(() => ({ setEinheitenart: vi.fn(), refresh: vi.fn() }));

vi.mock("../../../../_actions/fahrzeuge", () => ({
  setEinheitenart: (...args: unknown[]) => mocks.setEinheitenart(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

async function warte(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function artKnopf(text: string): HTMLElement {
  const treffer = queryAll("button[aria-pressed]").find((b) => b.textContent === text);
  if (!treffer) throw new Error(`Art nicht gefunden: ${text}`);
  return treffer;
}
const gewaehlt = () => queryAll("button[aria-pressed='true']").map((b) => b.textContent);

afterEach(async () => {
  await unmount();
  mocks.setEinheitenart.mockReset();
  mocks.refresh.mockReset();
});

describe("EinheitenartWahl — der Weg aus dem Zwischenstand (DRK-309)", () => {
  it("zeigt bei fehlender Zuordnung beide Arten ungewählt, sonst den Stand vom Server", async () => {
    await mount(<EinheitenartWahl id="alt-1" einheitenart={null} />);
    expect(gewaehlt()).toEqual([]);
    await unmount();
    await mount(<EinheitenartWahl id="f1" einheitenart="fahrzeug" />);
    expect(gewaehlt()).toEqual(["Fahrzeug"]);
  });

  it("speichert sofort, frischt die Seite auf und bietet den Rückweg an", async () => {
    mocks.setEinheitenart.mockResolvedValue({ ok: true });
    await mount(<EinheitenartWahl id="f1" einheitenart="fahrzeug" />);
    await clickElement(artKnopf("Tasche"));
    await warte();
    expect(mocks.setEinheitenart).toHaveBeenCalledWith({ id: "f1", einheitenart: "tasche" });
    // Die Art steht auch im Kopf und im Löschdialog: ohne Auffrischen widerspräche sich die Seite.
    expect(mocks.refresh).toHaveBeenCalledOnce();

    await clickElement(queryAll("button").find((b) => b.textContent === "Rückgängig")!);
    await warte();
    expect(mocks.setEinheitenart).toHaveBeenLastCalledWith({ id: "f1", einheitenart: "fahrzeug" });
  });

  it("bietet ohne vorherige Art keinen Rückweg an, den es nicht gibt", async () => {
    mocks.setEinheitenart.mockResolvedValue({ ok: true });
    await mount(<EinheitenartWahl id="alt-1" einheitenart={null} />);
    await clickElement(artKnopf("Tasche"));
    await warte();
    expect(document.body.textContent).toContain("Jetzt: Tasche");
    expect(document.body.textContent).not.toContain("Rückgängig");
  });

  it("behält den alten Stand und zeigt den Satz der Action, wenn sie ablehnt", async () => {
    mocks.setEinheitenart.mockResolvedValueOnce({ ok: false, fehler: "Diese Einheit gibt es nicht mehr. Lade die Seite neu." });
    await mount(<EinheitenartWahl id="weg" einheitenart="fahrzeug" />);
    await clickElement(artKnopf("Tasche"));
    await warte();
    expect(gewaehlt()).toEqual(["Fahrzeug"]);
    expect(document.body.textContent).toContain("Diese Einheit gibt es nicht mehr. Lade die Seite neu.");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("verbirgt einen geworfenen Fehler hinter einem festen Satz", async () => {
    mocks.setEinheitenart.mockRejectedValueOnce(new Error("SQLITE intern und geheim"));
    await mount(<EinheitenartWahl id="f1" einheitenart="fahrzeug" />);
    await clickElement(artKnopf("Tasche"));
    await warte();
    expect(document.body.textContent).toContain("Das konnte nicht gespeichert werden.");
    expect(document.body.textContent).not.toContain("SQLITE");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("schreibt nichts, wenn die schon gewählte Art noch einmal getippt wird", async () => {
    await mount(<EinheitenartWahl id="f1" einheitenart="fahrzeug" />);
    await clickElement(artKnopf("Fahrzeug"));
    await warte();
    expect(mocks.setEinheitenart).not.toHaveBeenCalled();
  });
});
