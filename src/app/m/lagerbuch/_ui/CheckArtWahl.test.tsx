// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { exists, mount, query, unmount } from "@/app/m/qr/_lib/test-dom";

vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({}));

import { CheckArtWahl } from "./CheckArtWahl";

afterEach(async () => { await unmount(); });

/** Mit technischem Check prüft `helfer/fahrzeug/page.test.tsx` dieselbe Komponente. */
describe("CheckArtWahl ohne technischen Check (IDA-551)", () => {
  it("zeigt dieselbe Kachel, ohne Technik; „Mangel melden“ geht an die Ausrüstung", async () => {
    await mount(
      <CheckArtWahl
        fahrzeug={{ id: "t-1", name: "Rucksack", kennung: null }} gescannt="x" letzterCheckText="01.01.2027, 10:00"
        wahl={{ technik: false, einsatz: null, offen: 2 }}
      />,
    );
    const href = (rolle: string) => query(`[data-rolle='${rolle}']`).getAttribute("href");
    expect(href("wahl-kurz")).toBe("/helfer/check?fz=t-1&gescannt=x&art=kurz");
    expect(query("[data-rolle='letzter-check']").textContent).toBe("Zuletzt 01.01.2027, 10:00");
    expect(href("wahl-voll")).toBe("/helfer/check?fz=t-1&gescannt=x&art=voll");
    expect(href("wahl-mangel")).toBe("/helfer/mangel?ort=t-1");
    expect(query("[data-rolle='wahl-mangel']").textContent).toContain("2 offen");
    expect(exists("[data-rolle='wahl-technik']")).toBe(false);
    expect(exists("[data-rolle='einsatz']")).toBe(false);
  });
});
