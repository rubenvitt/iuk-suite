// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { clickElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { FachetikettenBogen } from "./FachetikettenBogen";

afterEach(() => unmount());

const knopf = (text: string) => queryAll("button").find((b) => b.textContent!.startsWith(text))!;
const abgewaehlt = () => queryAll(".lb-fachkarteAbgewaehlt").map((k) => k.textContent);

describe("FachetikettenBogen", () => {
  it("zeigt je Fach nur den Namen und wählt zu Beginn alle", async () => {
    await mount(<FachetikettenBogen faecher={["Schrank links", "Rucksack – Deckelfach"]} />);
    expect(queryAll(".lb-fachkarte").map((k) => k.textContent)).toEqual(["Schrank links", "Rucksack – Deckelfach"]);
    expect(query(".lb-fachbogen").querySelector("svg, img")).toBeNull();
    expect(knopf("Drucken").textContent).toBe("Drucken (2)");
  });

  it("lässt einzelne Fächer, keines und wieder alle wählen", async () => {
    await mount(<FachetikettenBogen faecher={["A", "B"]} />);
    await clickElement(query("input[aria-label='A drucken']"));
    expect(abgewaehlt()).toEqual(["A"]);
    await clickElement(knopf("Keine"));
    expect(abgewaehlt()).toEqual(["A", "B"]);
    expect((knopf("Drucken") as HTMLButtonElement).disabled).toBe(true);
    await clickElement(knopf("Alle"));
    expect(abgewaehlt()).toEqual([]);
  });
});
