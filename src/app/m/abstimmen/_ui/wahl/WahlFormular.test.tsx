// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "antd";

vi.mock("../../_actions/wahl", () => ({ wahlAnlegen: vi.fn(), wahlBearbeiten: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { fill, mount, query, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";
import { wahlAnlegen } from "../../_actions/wahl";
import { WahlFormular } from "./WahlFormular";

const anlegen = vi.mocked(wahlAnlegen);
const markiert = (id: string) => query(`#${id}`).getAttribute("aria-invalid") === "true";
const satzZu = (id: string) => query(`#${query(`#${id}`).getAttribute("aria-describedby")}`).textContent;

beforeEach(() => anlegen.mockReset());
afterEach(unmount);

describe("WahlFormular: Fehler stehen am Feld (IDA-537)", () => {
  it("markiert Titel und Kandidierende, setzt den Fokus und nimmt die Marke beim Ändern weg", async () => {
    await mount(<App><WahlFormular /></App>);
    await submitForm();
    expect(anlegen).not.toHaveBeenCalled();
    expect(satzZu("wahl-titel")).toBe("Gib einen Titel an.");
    expect(markiert("wahl-kandidaten")).toBe(true);
    expect(document.activeElement).toBe(query("#wahl-titel"));

    await fill("#wahl-titel", "Jugendsprecherwahl");
    expect(markiert("wahl-titel")).toBe(false);
    expect(markiert("wahl-kandidaten")).toBe(true);
  });

  it("legt einen Satz des Servers an sein Feld", async () => {
    anlegen.mockResolvedValue({
      ok: false, fehler: "Ein Name darf höchstens 120 Zeichen lang sein.",
      feldFehler: { "kandidaten.0.name": "Ein Name darf höchstens 120 Zeichen lang sein." },
    });
    await mount(<App><WahlFormular /></App>);
    await fill("#wahl-titel", "Jugendsprecherwahl");
    await fill("#wahl-kandidaten", "Muster");
    await submitForm();
    expect(satzZu("wahl-kandidaten")).toBe("Ein Name darf höchstens 120 Zeichen lang sein.");
  });
});
