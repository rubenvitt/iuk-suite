// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, unmount } from "@/app/m/qr/_lib/test-dom";
import { ReihenfolgeDialog } from "./ReihenfolgeDialog";

afterEach(async () => {
  await unmount();
});

const zeilen = () => [...document.querySelectorAll<HTMLElement>("[data-rolle=reihenfolge-zeile]")];
const knopf = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const nachText = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")]
  .find((b) => b.textContent?.trim() === text)!;

describe("ReihenfolgeDialog (IDA-476)", () => {
  it("verschiebt mit den Pfeilen und speichert die ganze Liste", async () => {
    const speichern = vi.fn(async () => null);
    const schliessen = vi.fn();
    await mount(
      <ReihenfolgeDialog
        offen
        titel="Reihenfolge in Fach 1"
        eintraege={[{ id: "a", name: "Mull" }, { id: "b", name: "Pflaster" }, { id: "c", name: "Schere" }]}
        onSpeichern={speichern}
        onSchliessen={schliessen}
      />,
    );

    expect(zeilen().map((z) => z.textContent)).toEqual(["1Mull", "2Pflaster", "3Schere"]);
    expect(knopf("Mull nach oben").disabled).toBe(true);
    expect(knopf("Schere nach unten").disabled).toBe(true);
    expect(nachText("Speichern").disabled).toBe(true);

    await clickElement(knopf("Schere nach oben"));
    await clickElement(knopf("Mull nach unten"));
    expect(zeilen().map((z) => z.textContent)).toEqual(["1Schere", "2Mull", "3Pflaster"]);

    await clickElement(nachText("Speichern"));
    await act(async () => { await Promise.resolve(); });
    expect(speichern).toHaveBeenCalledWith(["c", "a", "b"]);
    expect(schliessen).toHaveBeenCalled();
  });

  it("zeigt den Fehlersatz und bleibt offen", async () => {
    const schliessen = vi.fn();
    await mount(
      <ReihenfolgeDialog
        offen
        titel="Reihenfolge"
        eintraege={[{ id: "a", name: "Mull" }, { id: "b", name: "Pflaster" }]}
        onSpeichern={async () => "Die Liste hat sich inzwischen geändert. Lade die Seite neu."}
        onSchliessen={schliessen}
      />,
    );
    await clickElement(knopf("Mull nach unten"));
    await clickElement(nachText("Speichern"));
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Die Liste hat sich inzwischen geändert.");
    expect(schliessen).not.toHaveBeenCalled();
  });
});
