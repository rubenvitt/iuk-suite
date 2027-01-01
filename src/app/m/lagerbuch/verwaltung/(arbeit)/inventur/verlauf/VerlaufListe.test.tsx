// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { VerlaufListe, type VerlaufZeile } from "./VerlaufListe";

const ZEILE: VerlaufZeile = { id: "i-1", href: "/verwaltung/inventur/verlauf/i-1", umfang: "Handlager", neben: "07.08.2026, Beispiel", positionen: 1, abweichungen: 0 };

afterEach(unmount);

describe("VerlaufListe", () => {
  it("sagt je Inventur, ob es gestimmt hat, und führt zu ihr", async () => {
    await mount(<VerlaufListe zeilen={[ZEILE, { ...ZEILE, id: "i-2", umfang: "RTW 1", positionen: 4, abweichungen: 2 }]} begrenzt />);
    expect(query("[data-zeile='i-1']").textContent).toContain("stimmt1 Artikel gezählt");
    expect(query("[data-zeile='i-2']").textContent).toContain("2 Abweichungen4 Artikel gezählt");
    expect(query("[data-zeile='i-1'] a").getAttribute("href")).toBe(ZEILE.href);
    expect(document.body.textContent).toContain("Die neuesten 2 Inventuren");

    await fill("input[type='search']", "rtw");
    expect(queryAll("[data-zeile]")).toHaveLength(1);
  });

  it("hat ohne Inventur kein Suchfeld", async () => {
    await mount(<VerlaufListe zeilen={[]} begrenzt={false} />);
    expect(document.body.textContent).toBe("Noch keine Inventur");
  });
});
