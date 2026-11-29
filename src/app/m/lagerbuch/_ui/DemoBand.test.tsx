// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, unmount, query, queryAll } from "@/app/m/qr/_lib/test-dom";
import LagerbuchLayout from "../layout";
import { DemoBand, istDemo } from "./DemoBand";

afterEach(async () => {
  await unmount();
  vi.unstubAllEnvs();
});

describe("DemoBand", () => {
  it("istDemo ist nur bei SUITE_DEMO=1 wahr", () => {
    expect(istDemo({ SUITE_DEMO: "1" })).toBe(true);
    for (const wert of [undefined, "", "0", "true"]) expect(istDemo({ SUITE_DEMO: wert })).toBe(false);
    vi.stubEnv("SUITE_DEMO", "1");
    expect(istDemo()).toBe(true);
  });

  it("zeigt den Text mit role=status", async () => {
    await mount(<DemoBand />);
    expect(query('[role="status"]').textContent).toBe("Dienstabend: Hier wird nur zur Übung gebucht.");
  });

  it("das Layout rendert das Band nur mit SUITE_DEMO=1", async () => {
    vi.stubEnv("SUITE_DEMO", "");
    await mount(<LagerbuchLayout><p>Inhalt</p></LagerbuchLayout>);
    expect(queryAll('[role="status"]')).toHaveLength(0);
    expect(query("p").textContent).toBe("Inhalt");
    await unmount();

    vi.stubEnv("SUITE_DEMO", "1");
    await mount(<LagerbuchLayout><p>Inhalt</p></LagerbuchLayout>);
    // Als erstes Kind, vor dem Inhalt.
    expect(query('[role="status"]').nextElementSibling?.textContent).toBe("Inhalt");
  });
});
