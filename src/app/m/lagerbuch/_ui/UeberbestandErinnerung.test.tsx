// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { mount, unmount, queryAll, exists, clickElement } from "@/app/m/qr/_lib/test-dom";
import { SCHLUESSEL, vergissFluechtig } from "../_lib/ueberbestand";
import { UeberbestandErinnerung } from "./UeberbestandErinnerung";

const STUNDE = 3_600_000;
const eintrag = (teil: Record<string, unknown> = {}) => ({
  fahrzeugId: "fz-1", fahrzeugName: "RTW 1", einheitenart: "fahrzeug", sollPositionId: "sp-1",
  fachLabel: "G3", artikelName: "Kühlkompresse", menge: 3, seit: Date.now() - 2 * STUNDE - 60_000, ...teil,
});

beforeEach(() => {
  // Mittags festhalten: „vor 2 Stunden“ kurz nach Mitternacht wäre „gestern“.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00+02:00"));
  localStorage.clear();
  vergissFluechtig();
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
});

describe("UeberbestandErinnerung (IDA-444)", () => {
  it("steht ohne Eintrag nicht da — auch kein leerer Kasten", async () => {
    await mount(<UeberbestandErinnerung />);
    expect(exists("[data-rolle='ueberbestand-erinnerung']")).toBe(false);
  });

  it("rendert auf dem Server nichts (die Merkliste liegt im Browser)", () => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify([eintrag()]));
    expect(renderToString(<UeberbestandErinnerung />)).toBe("");
  });

  it("nennt je Zeile Einheit, Zeit, Menge, Artikel und Fach; „Erledigt“ nimmt genau die eine weg", async () => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify([
      eintrag(),
      eintrag({ sollPositionId: "sp-2", fachLabel: "G4", artikelName: "Rettungsdecke", menge: 1 }),
      eintrag({ sollPositionId: "sp-alt", seit: Date.now() - 49 * STUNDE }),
    ]));
    await mount(<UeberbestandErinnerung />);
    const zeilen = () => queryAll("[data-rolle='ueberbestand-zeile']").map((z) => z.textContent);
    expect(zeilen()).toEqual([
      "Auf RTW 1 liegen seit 2 Stunden 3 × Kühlkompresse zu viel.G3Erledigt",
      "Auf RTW 1 liegt seit 2 Stunden 1 × Rettungsdecke zu viel.G4Erledigt",
    ]);
    await clickElement(queryAll("[data-rolle='ueberbestand-erledigt']")[0]);
    expect(zeilen()).toEqual(["Auf RTW 1 liegt seit 2 Stunden 1 × Rettungsdecke zu viel.G4Erledigt"]);
    expect(JSON.parse(localStorage.getItem(SCHLUESSEL)!).map((e: { sollPositionId: string }) => e.sollPositionId))
      .toEqual(["sp-2"]);
  });
});
